import assert from 'node:assert/strict';
import test from 'node:test';
import { createMcpHandler } from '../mcp-server/server.js';
import { createApp } from '../src/app.js';
import { createAuthService } from '../src/services/authService.js';
import { createBookingsService } from '../src/services/bookingsService.js';
import { createChatService, extractSlotHour, findLabInMessage, resolveTargetDate, verifyProposedBooking } from '../src/services/chatService.js';
import {
  ALLOWED_CLASS_TYPES,
  defaultGeminiChatClient,
  defaultGeminiClient,
  deterministicFallback,
  suggestClassForLab,
} from '../src/services/classSuggestionService.js';
import { AppError } from '../src/services/errors.js';
import { createLabsService, formatLocalDate, isSlotInPast } from '../src/services/labsService.js';
import { createMemoryStore } from './helpers/memoryStore.js';

function makeServices(now = () => new Date(2026, 11, 15, 7, 30, 0)) {
  const store = createMemoryStore();
  const authService = createAuthService({
    teachersData: store.teachersData,
    sessionsData: store.sessionsData,
  });
  const labsService = createLabsService({
    labsData: store.labsData,
    bookingsData: store.bookingsData,
    now,
  });
  const bookingsService = createBookingsService({
    labsData: store.labsData,
    bookingsData: store.bookingsData,
    now,
  });
  return { store, authService, labsService, bookingsService };
}

test('authService handles invalid credentials, missing fields, logout, and Google linking rules', async () => {
  const { authService, store } = makeServices();

  await assert.rejects(() => authService.loginWithPassword({ email: '', password: '' }), { statusCode: 400 });
  await assert.rejects(
    () => authService.loginWithPassword({ email: 'nobody@tu-sofia.bg', password: 'pw' }),
    { statusCode: 401 }
  );
  await assert.rejects(
    () => authService.loginWithPassword({ email: 'teacher@tu-sofia.bg', password: 'wrong' }),
    { statusCode: 401 }
  );

  const session = await authService.loginWithPassword({ email: 'teacher@tu-sofia.bg', password: 'password123' });
  assert.equal((await authService.getTeacherForToken(session.token)).email, 'teacher@tu-sofia.bg');
  assert.equal(await authService.getTeacherForToken(null), null);
  assert.equal(await authService.getTeacherForToken('nonexistent-token'), null);

  await authService.logout(null);
  await authService.logout(session.token);
  assert.equal(await authService.getTeacherForToken(session.token), null);

  await assert.rejects(() => authService.loginWithGoogleProfile({}), { statusCode: 400 });
  await assert.rejects(
    () =>
      authService.loginWithGoogleProfile({
        googleId: 'g-unverified',
        email: 'teacher@tu-sofia.bg',
        emailVerified: false,
      }),
    { statusCode: 403 }
  );

  // Create new Google-only teacher
  const created = await authService.loginWithGoogleProfile({
    googleId: 'g-new-1',
    email: 'newgoogle@tu-sofia.bg',
    emailVerified: true,
    name: '',
  });
  assert.equal(created.teacher.name, 'newgoogle');
  assert.equal(store.teachers.length, 3);

  // Returning Google user hits findByGoogleId branch
  const returning = await authService.loginWithGoogleProfile({
    googleId: 'g-new-1',
    email: 'newgoogle@tu-sofia.bg',
    emailVerified: true,
    name: 'New Google',
  });
  assert.equal(returning.teacher.id, created.teacher.id);

  // Google-only user cannot sign in with password
  await assert.rejects(
    () => authService.loginWithPassword({ email: 'newgoogle@tu-sofia.bg', password: 'password123' }),
    { statusCode: 401 }
  );

  // exchangeGoogleCode error branches
  await assert.rejects(
    () =>
      authService.exchangeGoogleCode({
        code: 'c',
        clientId: 'id',
        clientSecret: 'sec',
        redirectUri: 'http://localhost/cb',
        fetchImpl: async () => ({ ok: false }),
      }),
    { statusCode: 401 }
  );
  await assert.rejects(
    () =>
      authService.exchangeGoogleCode({
        code: 'c',
        clientId: 'id',
        clientSecret: 'sec',
        redirectUri: 'http://localhost/cb',
        fetchImpl: async (url) =>
          url.includes('oauth2.googleapis.com')
            ? { ok: true, json: async () => ({ access_token: 't' }) }
            : { ok: false },
      }),
    { statusCode: 401 }
  );
});

test('labsService validates labId, date, missing lab, and booked slot mapping', async () => {
  const { labsService, bookingsService } = makeServices();
  await assert.rejects(() => labsService.getLabDetails('abc', '2026-12-20'), { statusCode: 400 });
  await assert.rejects(() => labsService.getLabDetails(1, null), { statusCode: 400 });
  await assert.rejects(() => labsService.getLabDetails(1, 'bad-date'), { statusCode: 400 });
  await assert.rejects(() => labsService.getLabDetails(999, '2026-12-20'), { statusCode: 404 });

  await bookingsService.bookLab({ labId: 1, teacherId: 1, bookingDate: '2026-12-20', slotHour: 10 });
  const details = await labsService.getLabDetails(1, '2026-12-20');
  const slot10 = details.slots.find((s) => s.slotHour === 10);
  assert.equal(slot10.available, false);
  assert.equal(slot10.bookedByTeacherId, 1);
  assert.equal(slot10.bookedByName, 'Demo Teacher');

  const s1 = await labsService.suggestClass(1, '2026-12-20');
  assert.equal(s1.source, 'fallback');
  const s2 = await labsService.suggestClass(1, '2026-12-20', { modelName: 'gemini-2.5-flash' });
  assert.equal(s2.source, 'fallback');

  // Past-date & past-hour checks using explicit clock
  const midday = new Date(2026, 11, 15, 11, 15, 0);
  assert.equal(formatLocalDate(midday), '2026-12-15');
  assert.equal(isSlotInPast('2026-12-14', 17, midday), true);
  assert.equal(isSlotInPast('2026-12-16', 8, midday), false);
  assert.equal(isSlotInPast('2026-12-15', 11, midday), true);
  assert.equal(isSlotInPast('2026-12-15', 12, midday), false);
  assert.equal(typeof isSlotInPast('2000-01-01', 8), 'boolean');

  const middayLabs = createLabsService({
    labsData: makeServices().store.labsData,
    bookingsData: makeServices().store.bookingsData,
    now: () => midday,
  });
  const todayDetails = await middayLabs.getLabDetails(1, '2026-12-15');
  assert.equal(todayDetails.slots.find((s) => s.slotHour === 11).past, true);
  assert.equal(todayDetails.slots.find((s) => s.slotHour === 11).available, false);
  assert.equal(todayDetails.slots.find((s) => s.slotHour === 12).past, false);
  assert.equal(todayDetails.slots.find((s) => s.slotHour === 12).available, true);
});

test('bookingsService validates inputs, enforces owner-only cancellation, rejects past slots, and handles 23505 race', async () => {
  const { bookingsService } = makeServices(() => new Date(2026, 11, 15, 11, 15, 0));

  await assert.rejects(
    () => bookingsService.bookLab({ labId: 1, teacherId: null, bookingDate: '2026-12-20', slotHour: 9 }),
    { statusCode: 401 }
  );
  await assert.rejects(
    () => bookingsService.bookLab({ labId: -1, teacherId: 1, bookingDate: '2026-12-20', slotHour: 9 }),
    { statusCode: 400 }
  );
  await assert.rejects(
    () => bookingsService.bookLab({ labId: 1, teacherId: 1, bookingDate: '20-12-2026', slotHour: 9 }),
    { statusCode: 400 }
  );
  await assert.rejects(
    () => bookingsService.bookLab({ labId: 1, teacherId: 1, bookingDate: '2026-12-20', slotHour: 22 }),
    { statusCode: 400 }
  );
  await assert.rejects(
    () => bookingsService.bookLab({ labId: 1, teacherId: 1, bookingDate: '2026-12-14', slotHour: 15 }),
    { statusCode: 400, code: 'PAST_TIMESLOT' }
  );
  await assert.rejects(
    () => bookingsService.bookLab({ labId: 1, teacherId: 1, bookingDate: '2026-12-15', slotHour: 11 }),
    { statusCode: 400, code: 'PAST_TIMESLOT' }
  );
  await assert.rejects(
    () => bookingsService.bookLab({ labId: 999, teacherId: 1, bookingDate: '2026-12-20', slotHour: 9 }),
    { statusCode: 404 }
  );

  const created = await bookingsService.bookLab({ labId: 1, teacherId: 1, bookingDate: '2026-12-20', slotHour: 9 });

  await assert.rejects(() => bookingsService.cancelBooking({ bookingId: created.id, teacherId: null }), {
    statusCode: 401,
  });
  await assert.rejects(() => bookingsService.cancelBooking({ bookingId: 'bad', teacherId: 1 }), {
    statusCode: 400,
  });
  await assert.rejects(() => bookingsService.cancelBooking({ bookingId: 999, teacherId: 1 }), {
    statusCode: 404,
  });
  await assert.rejects(() => bookingsService.cancelBooking({ bookingId: created.id, teacherId: 2 }), {
    statusCode: 403,
  });

  // Simulate DB unique violation (23505) and unexpected DB error
  const racingService = createBookingsService({
    labsData: { async getLabById() { return { id: 1 }; } },
    bookingsData: {
      async listBookingsForLabDate() { return []; },
      async createBooking() {
        const err = new Error('dup');
        err.code = '23505';
        throw err;
      },
    },
    now: () => new Date(2026, 11, 15, 7, 30, 0),
  });
  await assert.rejects(
    () => racingService.bookLab({ labId: 1, teacherId: 1, bookingDate: '2026-12-20', slotHour: 10 }),
    { statusCode: 409 }
  );

  const brokenService = createBookingsService({
    labsData: { async getLabById() { return { id: 1 }; } },
    bookingsData: {
      async listBookingsForLabDate() { return []; },
      async createBooking() {
        throw new Error('db down');
      },
    },
    now: () => new Date(2026, 11, 15, 7, 30, 0),
  });
  await assert.rejects(
    () => brokenService.bookLab({ labId: 1, teacherId: 1, bookingDate: '2026-12-20', slotHour: 10 }),
    { message: 'db down' }
  );
});

test('classSuggestionService uses fake client, validates output, handles timeout, missing key, and fallbacks', async () => {
  await assert.rejects(() => suggestClassForLab(null), AppError);

  const labWithPcsLarge = { labNumber: 'C305', seatCapacity: 30, hasPcs: true, hasProjector: true, hasLargeScreen: false, hasWifi: false };
  const labWithPcsSmall = { labNumber: 'B101', seatCapacity: 20, hasPcs: true, hasProjector: false, hasLargeScreen: false, hasWifi: true };
  const labWithProjector = { labNumber: 'B202', seatCapacity: 18, hasPcs: false, hasProjector: true, hasLargeScreen: false, hasWifi: true };
  const labWithScreen = { labNumber: 'B203', seatCapacity: 18, hasPcs: false, hasProjector: false, hasLargeScreen: true, hasWifi: true };
  const labPlain = { labNumber: 'A100', seatCapacity: 15, hasPcs: false, hasProjector: false, hasLargeScreen: false, hasWifi: false };

  assert.equal(deterministicFallback(labWithPcsLarge), 'Computer Lab Exercise');
  assert.equal(deterministicFallback(labWithPcsSmall), 'Workshop / Group Project');
  assert.equal(deterministicFallback(labWithProjector), 'Multimedia Presentation');
  assert.equal(deterministicFallback(labWithScreen), 'Multimedia Presentation');
  assert.equal(deterministicFallback(labPlain), 'Lecture / Seminar');

  // Missing API key / omitted options -> fallback
  const noOpts = await suggestClassForLab(labWithPcsLarge);
  assert.equal(noOpts.source, 'fallback');
  const noKey = await suggestClassForLab(labWithPcsLarge, { apiKey: '' });
  assert.equal(noKey.source, 'fallback');
  assert.equal(noKey.suggestion, null);

  // Valid model response
  const ok = await suggestClassForLab(labWithPcsLarge, {
    apiKey: 'fake-key',
    client: async () => ALLOWED_CLASS_TYPES[0],
  });
  assert.equal(ok.source, 'model');
  assert.equal(ok.suggestion, ALLOWED_CLASS_TYPES[0]);

  // Unrecognized model response -> fallback
  const invalid = await suggestClassForLab(labWithPcsLarge, {
    apiKey: 'fake-key',
    client: async () => 'Underwater Basket Weaving',
  });
  assert.equal(invalid.source, 'fallback');
  assert.equal(invalid.suggestion, null);

  // Timeout / error -> fallback
  const failed = await suggestClassForLab(labWithPcsLarge, {
    apiKey: 'fake-key',
    timeoutMs: 10,
    client: async (_prompt, { signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      }),
  });
  assert.equal(failed.source, 'fallback');

  // defaultGeminiClient success & error paths with mocked global fetch
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: 'Lecture / Seminar' }] } }] }),
    });
    const text = await defaultGeminiClient('hi', { apiKey: 'k' });
    assert.equal(text, 'Lecture / Seminar');

    globalThis.fetch = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '' }] } }] }) });
    assert.equal(await defaultGeminiClient('hi', { apiKey: 'k', modelName: 'gemini-2.5-flash' }), '');

    globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });
    assert.equal(await defaultGeminiClient('hi', { apiKey: 'k', modelName: 'gemini-2.5-flash' }), '');

    globalThis.fetch = async () => ({ ok: false, status: 429 });
    await assert.rejects(() => defaultGeminiClient('hi', { apiKey: 'k' }), { message: 'Gemini API returned 429' });

    globalThis.fetch = async () => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: '{"reply":"Hi","action":null}' }] } }] }),
    });
    const chatRaw = await defaultGeminiChatClient(
      { systemPrompt: 'sys', contents: [{ role: 'user', parts: [{ text: 'hi' }] }] },
      { apiKey: 'k' }
    );
    assert.equal(chatRaw, '{"reply":"Hi","action":null}');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('chatService handles validation, read+confirm-to-book, verification, and fallbacks', async () => {
  const { store, labsService, bookingsService } = makeServices();
  const chatService = createChatService({ labsService });

  await assert.rejects(() => chatService.reply({ teacherId: null, message: 'hi' }), { statusCode: 401 });
  await assert.rejects(() => chatService.reply({ teacherId: 1, message: '   ' }), { statusCode: 400 });
  await assert.rejects(() => chatService.reply({ teacherId: 1, message: null }), { statusCode: 400 });
  await assert.rejects(() => chatService.reply({ teacherId: 1, message: 'a'.repeat(501) }), { statusCode: 400 });

  // Helper unit checks
  assert.equal(resolveTargetDate('check 2026-12-25', '2026-12-20', '2026-12-15'), '2026-12-25');
  assert.equal(resolveTargetDate('check tomorrow', '2026-12-20', '2026-12-15'), '2026-12-16');
  assert.equal(resolveTargetDate('check this', '2026-12-20', '2026-12-15'), '2026-12-20');
  assert.equal(resolveTargetDate('check this', 'bad-date', '2026-12-15'), '2026-12-15');

  const labs = await labsService.listLabs();
  assert.equal(findLabInMessage('lab #2', labs, null)?.id, 2);
  assert.equal(findLabInMessage('lab 999', labs, 1)?.id, 1);
  assert.equal(findLabInMessage('hello', labs, null), null);
  assert.equal(extractSlotHour('at 14'), 14);
  assert.equal(extractSlotHour('at 23'), null);
  assert.equal(extractSlotHour('no time'), null);

  // verifyProposedBooking edge cases
  assert.equal((await verifyProposedBooking(null, labsService)).valid, false);
  assert.equal((await verifyProposedBooking({ type: 'book', labId: 1 }, labsService)).valid, false);
  assert.equal((await verifyProposedBooking({ type: 'book', labId: 0, bookingDate: '2026-12-20', slotHour: 10 }, labsService)).valid, false);
  assert.equal((await verifyProposedBooking({ type: 'book', labId: 999, bookingDate: '2026-12-20', slotHour: 10 }, labsService)).valid, false);

  // Fallback without API key: general catalog, lab availability, booking proposal, booked slot, missing details
  const catalogFallback = await chatService.reply({ teacherId: 1, message: 'List labs', context: null }, { today: '2026-12-20' });
  assert.equal(catalogFallback.source, 'fallback');
  assert.equal(catalogFallback.proposedAction, null);
  assert.match(catalogFallback.reply, /C305/);

  const labFallback = await chatService.reply(
    { teacherId: 1, message: 'What is free in C305?' },
    { today: '2026-12-20', apiKey: '' }
  );
  assert.equal(labFallback.source, 'fallback');
  assert.match(labFallback.reply, /08:00–09:00/);

  const incompleteBook = await chatService.reply(
    { teacherId: 1, message: 'Please book a lab' },
    { today: '2026-12-20' }
  );
  assert.equal(incompleteBook.proposedAction, null);

  const incompleteBookMissingHour = await chatService.reply(
    { teacherId: 1, message: 'Please book C305' },
    { today: '2026-12-20' }
  );
  assert.equal(incompleteBookMissingHour.proposedAction, null);

  const bookProposalFallback = await chatService.reply(
    { teacherId: 1, message: 'Book C305 at 14:00 on 2026-12-20' },
    { today: '2026-12-20' }
  );
  assert.equal(bookProposalFallback.proposedAction?.type, 'book');
  assert.equal(bookProposalFallback.proposedAction?.slotHour, 14);

  // Book C305 (id=3) at 14:00 and test conflict + fully-booked fallback
  await bookingsService.bookLab({ labId: 3, teacherId: 1, bookingDate: '2026-12-20', slotHour: 14 });
  const bookedConflictFallback = await chatService.reply(
    { teacherId: 1, message: 'Reserve C305 at 14:00 on 2026-12-20' },
    { today: '2026-12-20' }
  );
  assert.equal(bookedConflictFallback.proposedAction, null);
  assert.match(bookedConflictFallback.reply, /already booked/i);

  for (const h of [8, 9, 10, 11, 12, 13, 15, 16, 17]) {
    await bookingsService.bookLab({ labId: 3, teacherId: 1, bookingDate: '2026-12-20', slotHour: h });
  }
  const fullDayFallback = await chatService.reply(
    { teacherId: 1, message: 'Any slots in C305 on 2026-12-20?' },
    { today: '2026-12-20' }
  );
  assert.match(fullDayFallback.reply, /No free timeslots remain/);

  // Model mode: valid read + valid confirm-to-book + booked slot rejection + invalid JSON + timeout
  let capturedPayload = null;
  const modelBook = await chatService.reply(
    {
      teacherId: 1,
      message: 'Book B101 at 10:00',
      history: [
        null,
        { role: 'user', text: 'Hi' },
        { role: 'assistant', text: 'Hello! How can I help?' },
      ],
      context: { labId: 1, date: '2026-12-20' },
    },
    {
      apiKey: 'fake-key',
      today: '2026-12-20',
      chatClient: async (payload) => {
        capturedPayload = payload;
        return JSON.stringify({
          reply: 'Lab B101 is free at 10:00.',
          action: { type: 'book', labId: 1, bookingDate: '2026-12-20', slotHour: 10 },
        });
      },
    }
  );
  assert.equal(modelBook.source, 'model');
  assert.equal(modelBook.proposedAction?.labNumber, 'B101');
  assert.equal(capturedPayload.contents.length, 3);
  assert.equal(capturedPayload.contents[1].role, 'model');

  const modelConflict = await chatService.reply(
    { teacherId: 1, message: 'Book C305 at 14:00 on 2026-12-20', history: 'not-array' },
    {
      apiKey: 'fake-key',
      today: '2026-12-20',
      chatClient: async () =>
        JSON.stringify({
          reply: 'Trying to book.',
          action: { type: 'book', labId: 3, bookingDate: '2026-12-20', slotHour: 14 },
        }),
    }
  );
  assert.equal(modelConflict.source, 'model');
  assert.equal(modelConflict.proposedAction, null);
  assert.match(modelConflict.reply, /already booked/);

  // Past slot rejection in chat fallback and model verification
  const pastFallback = await chatService.reply(
    { teacherId: 1, message: 'Book C305 at 10:00 on 2026-12-14' },
    { today: '2026-12-15' }
  );
  assert.equal(pastFallback.proposedAction, null);
  assert.match(pastFallback.reply, /already passed/);

  const pastModel = await chatService.reply(
    { teacherId: 1, message: 'Book C305 at 10:00 on 2026-12-14' },
    {
      apiKey: 'fake-key',
      today: '2026-12-15',
      chatClient: async () =>
        JSON.stringify({
          reply: 'Checking that slot.',
          action: { type: 'book', labId: 3, bookingDate: '2026-12-14', slotHour: 10 },
        }),
    }
  );
  assert.equal(pastModel.proposedAction, null);
  assert.match(pastModel.reply, /already passed/);

  const invalidJsonReply = await chatService.reply(
    { teacherId: 1, message: 'Hello' },
    { apiKey: 'fake-key', today: '2026-12-20', chatClient: async () => 'not json' }
  );
  assert.equal(invalidJsonReply.source, 'fallback');

  const emptyReplyJson = await chatService.reply(
    { teacherId: 1, message: 'Hello' },
    { apiKey: 'fake-key', today: '2026-12-20', chatClient: async () => '{"reply":"  "}' }
  );
  assert.equal(emptyReplyJson.source, 'fallback');

  const timeoutReply = await chatService.reply(
    { teacherId: 1, message: 'Hello' },
    {
      apiKey: 'fake-key',
      timeoutMs: 10,
      today: '2026-12-20',
      chatClient: async (_payload, { signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    }
  );
  assert.equal(timeoutReply.source, 'fallback');

  // Plain lab with no hardware features + empty lab catalog branch
  store.labs.splice(0, store.labs.length, {
    id: 4,
    labNumber: 'A100',
    seatCapacity: 12,
    hasPcs: false,
    hasProjector: false,
    hasLargeScreen: false,
    hasWifi: false,
  });
  const plainCatalog = await chatService.reply({ teacherId: 1, message: 'List labs' });
  assert.match(plainCatalog.reply, /Lab A100 \(id=4, 12 seats\)/);

  store.labs.length = 0;
  const emptyCatalog = await chatService.reply({ teacherId: 1, message: 'List labs' }, { today: '2026-12-20' });
  assert.match(emptyCatalog.reply, /No labs are configured yet/);
});

test('MCP handler supports lab_list, lab_availability, and requires MCP_TOKEN for lab_booking', async () => {
  const { authService, labsService, bookingsService } = makeServices();
  const handle = createMcpHandler({ authService, labsService, bookingsService });

  const listReply = await handle({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'lab_list', arguments: {} },
  });
  assert.equal(listReply.result.isError, false);
  assert.equal(JSON.parse(listReply.result.content[0].text).length, 3);

  const availReply = await handle({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'lab_availability', arguments: { labId: 1, date: '2026-12-22' } },
  });
  assert.equal(availReply.result.isError, false);

  const unauthBooking = await handle(
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'lab_booking', arguments: { labId: 1, date: '2026-12-22', slotHour: 10 } },
    },
    null
  );
  assert.equal(unauthBooking.result.isError, true);
});

test('HTTP routes handle health, auth, suggest-class, and Google OAuth callback', async () => {
  const { authService, labsService, bookingsService } = makeServices();
  const app = createApp({
    authService,
    labsService,
    bookingsService,
    config: {
      geminiApiKey: 'fake-key',
      modelClient: async () => 'Workshop / Group Project',
      chatClient: async () => JSON.stringify({ reply: 'Here are the labs.', action: null }),
      googleClientId: 'cid',
      googleClientSecret: 'csecret',
      publicBaseUrl: 'http://localhost:3000',
      fetchImpl: async (url) => {
        if (url.includes('oauth2.googleapis.com')) {
          return { ok: true, json: async () => ({ access_token: 'tok' }) };
        }
        return {
          ok: true,
          json: async () => ({ sub: 'g-1', email: 'teacher@tu-sofia.bg', email_verified: true, name: 'Demo' }),
        };
      },
    },
  });

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);

    const unauthApi = await fetch(`${baseUrl}/api/labs`);
    assert.equal(unauthApi.status, 401);

    const oauthCallback = await fetch(`${baseUrl}/api/auth/google/callback?code=abc`, { redirect: 'manual' });
    assert.equal(oauthCallback.status, 302);
    const cookie = oauthCallback.headers.get('set-cookie').split(';')[0];

    const me = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } });
    assert.equal(me.status, 200);

    const suggest = await fetch(`${baseUrl}/api/labs/1/suggest-class`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ date: '2026-12-22' }),
    });
    assert.equal(suggest.status, 200);
    const suggestBody = await suggest.json();
    assert.equal(suggestBody.suggestion, 'Workshop / Group Project');

    const unauthChat = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hi' }),
    });
    assert.equal(unauthChat.status, 401);

    const chatRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ message: 'List labs', context: { date: '2026-12-22' } }),
    });
    assert.equal(chatRes.status, 200);
    const chatBody = await chatRes.json();
    assert.equal(chatBody.source, 'model');

    const badChat = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ message: '' }),
    });
    assert.equal(badChat.status, 400);

    const logout = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST', headers: { Cookie: cookie } });
    assert.equal(logout.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
