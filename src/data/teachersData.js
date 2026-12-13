/**
 * Data access for teachers. All SQL lives here.
 * @param {import('pg').Pool} pool
 */
export function createTeachersData(pool) {
  return {
    async findByEmail(email) {
      const { rows } = await pool.query(
        `SELECT id, email, password_hash, google_id, name
         FROM teachers
         WHERE LOWER(email) = LOWER($1)`,
        [email]
      );
      return rows[0] ? mapTeacher(rows[0]) : null;
    },

    async findByGoogleId(googleId) {
      const { rows } = await pool.query(
        `SELECT id, email, password_hash, google_id, name
         FROM teachers
         WHERE google_id = $1`,
        [googleId]
      );
      return rows[0] ? mapTeacher(rows[0]) : null;
    },

    async findById(id) {
      const { rows } = await pool.query(
        `SELECT id, email, password_hash, google_id, name
         FROM teachers
         WHERE id = $1`,
        [id]
      );
      return rows[0] ? mapTeacher(rows[0]) : null;
    },

    async createTeacher({ email, passwordHash = null, googleId = null, name }) {
      const { rows } = await pool.query(
        `INSERT INTO teachers (email, password_hash, google_id, name)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, password_hash, google_id, name`,
        [email.toLowerCase(), passwordHash, googleId, name]
      );
      return mapTeacher(rows[0]);
    },

    async linkGoogleId(teacherId, googleId) {
      const { rows } = await pool.query(
        `UPDATE teachers
         SET google_id = $2
         WHERE id = $1
         RETURNING id, email, password_hash, google_id, name`,
        [teacherId, googleId]
      );
      return rows[0] ? mapTeacher(rows[0]) : null;
    },
  };
}

function mapTeacher(row) {
  return {
    id: Number(row.id),
    email: row.email,
    passwordHash: row.password_hash,
    googleId: row.google_id,
    name: row.name,
  };
}
