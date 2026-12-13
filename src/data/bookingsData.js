/**
 * Data access for lab bookings (`booked` table). All SQL lives here.
 * @param {import('pg').Pool} pool
 */
export function createBookingsData(pool) {
  return {
    async listBookingsForLabDate(labId, bookingDate) {
      const { rows } = await pool.query(
        `SELECT b.id, b.lab_id, b.teacher_id, TO_CHAR(b.booking_date, 'YYYY-MM-DD') AS booking_date,
                b.slot_hour, t.name AS teacher_name
         FROM booked b
         JOIN teachers t ON t.id = b.teacher_id
         WHERE b.lab_id = $1 AND b.booking_date = $2
         ORDER BY b.slot_hour ASC`,
        [labId, bookingDate]
      );
      return rows.map(mapBooking);
    },

    async findBookingById(id) {
      const { rows } = await pool.query(
        `SELECT b.id, b.lab_id, b.teacher_id, TO_CHAR(b.booking_date, 'YYYY-MM-DD') AS booking_date,
                b.slot_hour, t.name AS teacher_name
         FROM booked b
         JOIN teachers t ON t.id = b.teacher_id
         WHERE b.id = $1`,
        [id]
      );
      return rows[0] ? mapBooking(rows[0]) : null;
    },

    async createBooking({ labId, teacherId, bookingDate, slotHour }) {
      const { rows } = await pool.query(
        `INSERT INTO booked (lab_id, teacher_id, booking_date, slot_hour)
         VALUES ($1, $2, $3, $4)
         RETURNING id, lab_id, teacher_id, TO_CHAR(booking_date, 'YYYY-MM-DD') AS booking_date, slot_hour`,
        [labId, teacherId, bookingDate, slotHour]
      );
      return mapBooking(rows[0]);
    },

    async deleteBookingById(id) {
      const { rowCount } = await pool.query('DELETE FROM booked WHERE id = $1', [id]);
      return rowCount > 0;
    },
  };
}

function mapBooking(row) {
  return {
    id: Number(row.id),
    labId: Number(row.lab_id),
    teacherId: Number(row.teacher_id),
    bookingDate: row.booking_date,
    slotHour: Number(row.slot_hour),
    teacherName: row.teacher_name ?? null,
  };
}
