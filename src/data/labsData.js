/**
 * Data access for labs. All SQL lives here.
 * @param {import('pg').Pool} pool
 */
export function createLabsData(pool) {
  return {
    async listLabs() {
      const { rows } = await pool.query(
        `SELECT id, lab_number, seat_capacity, has_pcs, has_projector, has_large_screen, has_wifi
         FROM labs
         ORDER BY lab_number ASC`
      );
      return rows.map(mapLab);
    },

    async getLabById(id) {
      const { rows } = await pool.query(
        `SELECT id, lab_number, seat_capacity, has_pcs, has_projector, has_large_screen, has_wifi
         FROM labs
         WHERE id = $1`,
        [id]
      );
      return rows[0] ? mapLab(rows[0]) : null;
    },
  };
}

function mapLab(row) {
  return {
    id: Number(row.id),
    labNumber: row.lab_number,
    seatCapacity: Number(row.seat_capacity),
    hasPcs: Boolean(row.has_pcs),
    hasProjector: Boolean(row.has_projector),
    hasLargeScreen: Boolean(row.has_large_screen),
    hasWifi: Boolean(row.has_wifi),
  };
}
