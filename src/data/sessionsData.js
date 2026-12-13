/**
 * Data access for sessions. All SQL lives here.
 * @param {import('pg').Pool} pool
 */
export function createSessionsData(pool) {
  return {
    async createSession({ token, teacherId, expiresAt }) {
      await pool.query(
        `INSERT INTO sessions (token, teacher_id, expires_at)
         VALUES ($1, $2, $3)`,
        [token, teacherId, expiresAt]
      );
      return { token, teacherId, expiresAt };
    },

    async findSessionByToken(token) {
      const { rows } = await pool.query(
        `SELECT s.token, s.teacher_id, s.expires_at, t.email, t.name
         FROM sessions s
         JOIN teachers t ON t.id = s.teacher_id
         WHERE s.token = $1 AND s.expires_at > NOW()`,
        [token]
      );
      if (!rows[0]) return null;
      return {
        token: rows[0].token,
        teacherId: Number(rows[0].teacher_id),
        expiresAt: rows[0].expires_at,
        teacher: {
          id: Number(rows[0].teacher_id),
          email: rows[0].email,
          name: rows[0].name,
        },
      };
    },

    async deleteSession(token) {
      await pool.query('DELETE FROM sessions WHERE token = $1', [token]);
    },
  };
}
