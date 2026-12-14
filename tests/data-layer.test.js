import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createBookingsData } from '../src/data/bookingsData.js';
import { runMigrations } from '../src/data/db.js';
import { createLabsData } from '../src/data/labsData.js';
import { createSessionsData } from '../src/data/sessionsData.js';
import { createTeachersData } from '../src/data/teachersData.js';

function createFakePool(responder) {
  const calls = [];
  const query = async (sql, params = []) => {
    calls.push({ sql, params });
    return responder(sql, params);
  };
  return {
    calls,
    query,
    async connect() {
      return {
        query,
        release() {},
      };
    },
  };
}

test('labsData queries and maps lab rows', async () => {
  const pool = createFakePool((sql) => {
    if (sql.includes('WHERE id = $1')) {
      return {
        rows: [
          {
            id: '1',
            lab_number: 'B101',
            seat_capacity: '24',
            has_pcs: true,
            has_projector: false,
            has_large_screen: true,
            has_wifi: true,
          },
        ],
      };
    }
    return {
      rows: [
        {
          id: '1',
          lab_number: 'B101',
          seat_capacity: '24',
          has_pcs: true,
          has_projector: false,
          has_large_screen: true,
          has_wifi: true,
        },
      ],
    };
  });

  const labsData = createLabsData(pool);
  const all = await labsData.listLabs();
  assert.equal(all.length, 1);
  assert.equal(all[0].labNumber, 'B101');

  const one = await labsData.getLabById(1);
  assert.equal(one.seatCapacity, 24);
});

test('teachersData, sessionsData, and bookingsData execute expected SQL and map rows', async () => {
  const pool = createFakePool((sql) => {
    if (sql.includes('FROM teachers')) {
      return { rows: [{ id: '1', email: 't@tu.bg', password_hash: 'h', google_id: null, name: 'T' }] };
    }
    if (sql.includes('INSERT INTO teachers') || sql.includes('UPDATE teachers')) {
      return { rows: [{ id: '2', email: 't2@tu.bg', password_hash: null, google_id: 'g1', name: 'T2' }] };
    }
    if (sql.includes('FROM sessions')) {
      return {
        rows: [{ token: 'tok', teacher_id: '1', expires_at: new Date(), email: 't@tu.bg', name: 'T' }],
      };
    }
    if (sql.includes('DELETE FROM booked')) {
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes('FROM booked') || sql.includes('INSERT INTO booked')) {
      return {
        rows: [
          { id: '5', lab_id: '1', teacher_id: '1', booking_date: '2026-12-20', slot_hour: '10', teacher_name: 'T' },
        ],
      };
    }
    return { rows: [], rowCount: 0 };
  });

  const teachersData = createTeachersData(pool);
  assert.equal((await teachersData.findByEmail('t@tu.bg')).id, 1);
  assert.equal((await teachersData.findByGoogleId('g1')).id, 1);
  assert.equal((await teachersData.findById(1)).email, 't@tu.bg');
  assert.equal((await teachersData.createTeacher({ email: 't2@tu.bg', name: 'T2' })).id, 2);
  assert.equal((await teachersData.linkGoogleId(2, 'g1')).googleId, 'g1');

  const sessionsData = createSessionsData(pool);
  await sessionsData.createSession({ token: 'tok', teacherId: 1, expiresAt: new Date() });
  assert.equal((await sessionsData.findSessionByToken('tok')).teacherId, 1);
  await sessionsData.deleteSession('tok');

  const bookingsData = createBookingsData(pool);
  assert.equal((await bookingsData.listBookingsForLabDate(1, '2026-12-20')).length, 1);
  assert.equal((await bookingsData.findBookingById(5)).slotHour, 10);
  assert.equal((await bookingsData.createBooking({ labId: 1, teacherId: 1, bookingDate: '2026-12-20', slotHour: 10 })).id, 5);
  assert.equal(await bookingsData.deleteBookingById(5), true);
});

test('runMigrations applies pending SQL migrations in order', async () => {
  const pool = createFakePool((sql) => {
    if (sql.includes('SELECT filename FROM schema_migrations')) {
      return { rows: [{ filename: '001_create_labs.sql' }] };
    }
    return { rows: [] };
  });

  await runMigrations(pool, path.resolve('migrations'));
  const appliedInserts = pool.calls.filter((c) => c.sql.includes('INSERT INTO schema_migrations'));
  assert.deepEqual(
    appliedInserts.map((c) => c.params[0]),
    ['002_create_teachers_and_bookings.sql', '003_seed_second_teacher.sql']
  );
});
