import assert from 'node:assert/strict';
import test from 'node:test';
import { createMcpHandler } from '../mcp-server/server.js';
import { createApp } from '../src/app.js';
import { createAuthService } from '../src/services/authService.js';
import { createBookingsService } from '../src/services/bookingsService.js';
import { createLabsService, formatLocalDate } from '../src/services/labsService.js';
import { createMemoryStore } from './helpers/memoryStore.js';

function futureDate(daysAhead = 1) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return formatLocalDate(d);
}

function pastDate(daysBack = 1) {
  const d = new Date();
  d.setDate(d.getDate() - daysBack);
  return formatLocalDate(d);
}

function setupTestContext(config = {}) {
  const store = createMemoryStore();
  const authService = createAuthService({
    teachersData: store.teachersData,
    sessionsData: store.sessionsData,
  });
  const labsService = createLabsService({
    labsData: store.labsData,
    bookingsData: store.bookingsData,
  });
  const bookingsService = createBookingsService({
    labsData: store.labsData,
    bookingsData: store.bookingsData,
  });
  const app = createApp({ authService, labsService, bookingsService, config });
  const mcpHandle = createMcpHandler({ authService, labsService, bookingsService });
  return { store, authService, labsService, bookingsService, app, mcpHandle };
}

async function withServer(app, fn) {
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function signInCookie(baseUrl, email = 'teacher@tu-sofia.bg', password = 'password123') {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  return cookie;
}

test('AC-1 A signed-in teacher who opens /labs sees only list of all labs', async () => {
  const { app } = setupTestContext();
  await withServer(app, async (baseUrl) => {
    const cookie = await signInCookie(baseUrl);
    const pageRes = await fetch(`${baseUrl}/labs`, { headers: { Cookie: cookie } });
    assert.equal(pageRes.status, 200);
    const html = await pageRes.text();
    assert.match(html, /Available Labs/);

    const apiRes = await fetch(`${baseUrl}/api/labs`, { headers: { Cookie: cookie } });
    assert.equal(apiRes.status, 200);
    const data = await apiRes.json();
    assert.equal(data.labs.length, 3);
  });
});

test('AC-2 A signed-in teacher who books already booked lab sees "This lab is already booked" and no new row appears in booked', async () => {
  const { app, store } = setupTestContext();
  const date = futureDate(1);
  await withServer(app, async (baseUrl) => {
    const cookie = await signInCookie(baseUrl);
    const first = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ labId: 1, bookingDate: date, slotHour: 10 }),
    });
    assert.equal(first.status, 201);
    assert.equal(store.booked.length, 1);

    const second = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ labId: 1, bookingDate: date, slotHour: 10 }),
    });
    assert.equal(second.status, 409);
    const body = await second.json();
    assert.equal(body.error, 'This lab is already booked');
    assert.equal(store.booked.length, 1);
  });
});

test('AC-3 A signed-in teacher who opens a lab sees the lab specs and available timeslots', async () => {
  const { app } = setupTestContext();
  const date = futureDate(1);
  await withServer(app, async (baseUrl) => {
    const cookie = await signInCookie(baseUrl);
    const res = await fetch(`${baseUrl}/api/labs/1?date=${date}`, { headers: { Cookie: cookie } });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.lab.labNumber, 'B101');
    assert.equal(data.slots.length, 10);
    assert.equal(data.slots[0].available, true);
  });
});

test('AC-4 A lab that is already booked gets 409 and no new row appears in booked', async () => {
  const { app, store } = setupTestContext();
  const date = futureDate(2);
  await withServer(app, async (baseUrl) => {
    const cookie = await signInCookie(baseUrl);
    await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ labId: 2, bookingDate: date, slotHour: 9 }),
    });
    const conflict = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ labId: 2, bookingDate: date, slotHour: 9 }),
    });
    assert.equal(conflict.status, 409);
    assert.equal(store.booked.length, 1);
  });
});

test('AC-5 The MCP tool lab_booking refuses an already booked lab with the same message the API returns', async () => {
  const { app, mcpHandle, authService } = setupTestContext();
  const date = futureDate(3);
  const { token } = await authService.loginWithPassword({
    email: 'teacher@tu-sofia.bg',
    password: 'password123',
  });

  await withServer(app, async (baseUrl) => {
    const cookie = await signInCookie(baseUrl);
    await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ labId: 1, bookingDate: date, slotHour: 11 }),
    });

    const apiConflict = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ labId: 1, bookingDate: date, slotHour: 11 }),
    });
    const apiBody = await apiConflict.json();

    const mcpReply = await mcpHandle(
      {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'lab_booking', arguments: { labId: 1, date, slotHour: 11 } },
      },
      token
    );
    assert.equal(mcpReply.result.isError, true);
    assert.equal(mcpReply.result.content[0].text, apiBody.error);
  });
});

test('AC-6 Cancelling a booking frees the lab, and the lab accepts a new booking immediately', async () => {
  const { app } = setupTestContext();
  const date = futureDate(4);
  await withServer(app, async (baseUrl) => {
    const cookie = await signInCookie(baseUrl);
    const created = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ labId: 1, bookingDate: date, slotHour: 14 }),
    });
    const { booking } = await created.json();

    const del = await fetch(`${baseUrl}/api/bookings/${booking.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(del.status, 200);

    const rebooked = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ labId: 1, bookingDate: date, slotHour: 14 }),
    });
    assert.equal(rebooked.status, 201);
  });
});

test('AC-7 A signed-in teacher who books an available 1-hour timeslot sees confirmation and one row appears in booked', async () => {
  const { app, store } = setupTestContext();
  const date = futureDate(5);
  await withServer(app, async (baseUrl) => {
    const cookie = await signInCookie(baseUrl);
    const res = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ labId: 3, bookingDate: date, slotHour: 8 }),
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.booking.labId, 3);
    assert.equal(store.booked.length, 1);
  });
});

test('AC-8 A signed-in teacher who opens a lab sees seat capacity and PCs, projector, large screen, WiFi', async () => {
  const { app } = setupTestContext();
  const date = futureDate(5);
  await withServer(app, async (baseUrl) => {
    const cookie = await signInCookie(baseUrl);
    const res = await fetch(`${baseUrl}/api/labs/3?date=${date}`, { headers: { Cookie: cookie } });
    assert.equal(res.status, 200);
    const { lab } = await res.json();
    assert.equal(lab.seatCapacity, 30);
    assert.equal(lab.hasPcs, true);
    assert.equal(lab.hasProjector, true);
    assert.equal(lab.hasLargeScreen, false);
    assert.equal(lab.hasWifi, false);
  });
});

test('AC-9 Signing in with Google using an existing password account email signs into that account with no second row', async () => {
  const { authService, store } = setupTestContext();
  const initialCount = store.teachers.length;
  const result = await authService.loginWithGoogleProfile({
    googleId: 'google-sub-123',
    email: 'teacher@tu-sofia.bg',
    emailVerified: true,
    name: 'Demo Teacher',
  });
  assert.equal(result.teacher.id, 1);
  assert.equal(store.teachers.length, initialCount);
});

test('AC-10 A user who opens /labs without signing in lands on /login instead', async () => {
  const { app } = setupTestContext();
  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/labs`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '/login');
  });
});

test('AC-11 After signing in with seeded account, /labs shows labs with number, specs, and available timeslots', async () => {
  const { app } = setupTestContext();
  const date = futureDate(6);
  await withServer(app, async (baseUrl) => {
    const cookie = await signInCookie(baseUrl, 'teacher@tu-sofia.bg', 'password123');
    const listRes = await fetch(`${baseUrl}/api/labs`, { headers: { Cookie: cookie } });
    const { labs } = await listRes.json();
    assert.deepEqual(labs.map((l) => l.labNumber), ['B101', 'B202', 'C305']);

    const labRes = await fetch(`${baseUrl}/api/labs/${labs[0].id}?date=${date}`, { headers: { Cookie: cookie } });
    const details = await labRes.json();
    assert.equal(details.slots.filter((s) => s.available).length, 10);
  });
});

test('AC-12 Deleting a booking row in the database and reloading /labs removes that booking', async () => {
  const { app, store } = setupTestContext();
  const date = futureDate(7);
  await withServer(app, async (baseUrl) => {
    const cookie = await signInCookie(baseUrl);
    const res = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ labId: 1, bookingDate: date, slotHour: 12 }),
    });
    const { booking } = await res.json();
    await store.bookingsData.deleteBookingById(booking.id);

    const detailsRes = await fetch(`${baseUrl}/api/labs/1?date=${date}`, { headers: { Cookie: cookie } });
    const details = await detailsRes.json();
    const slot12 = details.slots.find((s) => s.slotHour === 12);
    assert.equal(slot12.available, true);
  });
});

test('AC-13 Booking a timeslot that has already passed is refused with 400 via API and MCP, and no row appears in booked', async () => {
  const { app, store, mcpHandle, authService } = setupTestContext();
  const yesterday = pastDate(1);
  const { token } = await authService.loginWithPassword({
    email: 'teacher@tu-sofia.bg',
    password: 'password123',
  });

  await withServer(app, async (baseUrl) => {
    const cookie = await signInCookie(baseUrl);
    const res = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ labId: 1, bookingDate: yesterday, slotHour: 10 }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, 'Cannot book a timeslot that has already passed.');
    assert.equal(store.booked.length, 0);

    const detailsRes = await fetch(`${baseUrl}/api/labs/1?date=${yesterday}`, { headers: { Cookie: cookie } });
    const details = await detailsRes.json();
    assert.equal(details.slots.every((s) => s.past && !s.available), true);

    const mcpReply = await mcpHandle(
      {
        jsonrpc: '2.0',
        id: 13,
        method: 'tools/call',
        params: { name: 'lab_booking', arguments: { labId: 1, date: yesterday, slotHour: 10 } },
      },
      token
    );
    assert.equal(mcpReply.result.isError, true);
    assert.equal(mcpReply.result.content[0].text, body.error);
    assert.equal(store.booked.length, 0);
  });
});
