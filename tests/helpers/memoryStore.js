import bcrypt from 'bcryptjs';

/**
 * In-memory test store matching src/data/* interfaces for fast, DB-free CI tests.
 */
export function createMemoryStore() {
  const labs = [
    { id: 1, labNumber: 'B101', seatCapacity: 24, hasPcs: true, hasProjector: false, hasLargeScreen: true, hasWifi: true },
    { id: 2, labNumber: 'B202', seatCapacity: 18, hasPcs: false, hasProjector: true, hasLargeScreen: true, hasWifi: true },
    { id: 3, labNumber: 'C305', seatCapacity: 30, hasPcs: true, hasProjector: true, hasLargeScreen: false, hasWifi: false },
  ];

  const passwordHash = bcrypt.hashSync('password123', 4);
  const teachers = [
    { id: 1, email: 'teacher@tu-sofia.bg', passwordHash, googleId: null, name: 'Demo Teacher' },
    { id: 2, email: 'other@tu-sofia.bg', passwordHash, googleId: null, name: 'Other Teacher' },
  ];

  const sessions = new Map();
  const booked = [];
  let nextTeacherId = 3;
  let nextBookingId = 1;

  return {
    labs,
    teachers,
    sessions,
    booked,
    labsData: {
      async listLabs() {
        return labs.map((l) => ({ ...l }));
      },
      async getLabById(id) {
        const found = labs.find((l) => l.id === id);
        return found ? { ...found } : null;
      },
    },
    teachersData: {
      async findByEmail(email) {
        return teachers.find((t) => t.email.toLowerCase() === email.toLowerCase()) || null;
      },
      async findByGoogleId(googleId) {
        return teachers.find((t) => t.googleId === googleId) || null;
      },
      async findById(id) {
        return teachers.find((t) => t.id === id) || null;
      },
      async createTeacher({ email, passwordHash: ph = null, googleId = null, name }) {
        const teacher = { id: nextTeacherId++, email: email.toLowerCase(), passwordHash: ph, googleId, name };
        teachers.push(teacher);
        return teacher;
      },
      async linkGoogleId(teacherId, googleId) {
        const t = teachers.find((x) => x.id === teacherId);
        if (!t) return null;
        t.googleId = googleId;
        return t;
      },
    },
    sessionsData: {
      async createSession({ token, teacherId, expiresAt }) {
        sessions.set(token, { token, teacherId, expiresAt });
        return { token, teacherId, expiresAt };
      },
      async findSessionByToken(token) {
        const s = sessions.get(token);
        if (!s || s.expiresAt <= new Date()) return null;
        const t = teachers.find((x) => x.id === s.teacherId);
        return t ? { ...s, teacher: { id: t.id, email: t.email, name: t.name } } : null;
      },
      async deleteSession(token) {
        sessions.delete(token);
      },
    },
    bookingsData: {
      async listBookingsForLabDate(labId, bookingDate) {
        return booked
          .filter((b) => b.labId === labId && b.bookingDate === bookingDate)
          .map((b) => {
            const t = teachers.find((x) => x.id === b.teacherId);
            return { ...b, teacherName: t?.name ?? null };
          });
      },
      async findBookingById(id) {
        const b = booked.find((x) => x.id === id);
        if (!b) return null;
        const t = teachers.find((x) => x.id === b.teacherId);
        return { ...b, teacherName: t?.name ?? null };
      },
      async createBooking({ labId, teacherId, bookingDate, slotHour }) {
        if (booked.some((b) => b.labId === labId && b.bookingDate === bookingDate && b.slotHour === slotHour)) {
          const err = new Error('duplicate key');
          err.code = '23505';
          throw err;
        }
        const row = { id: nextBookingId++, labId, teacherId, bookingDate, slotHour, teacherName: null };
        booked.push(row);
        return { ...row };
      },
      async deleteBookingById(id) {
        const idx = booked.findIndex((b) => b.id === id);
        if (idx === -1) return false;
        booked.splice(idx, 1);
        return true;
      },
    },
  };
}
