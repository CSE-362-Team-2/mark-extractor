import { pool } from "../config/db.js";
import type {
  SafeUser,
  User,
  UserWithDocumentCount,
} from "../types/userType.js";

export const UserModel = {
  // The role is never a parameter: registration can only create normal users.
  // Returns null when the email is already taken.
  async create(
    name: string,
    email: string,
    hashedPassword: string,
  ): Promise<SafeUser | null> {
    const query = `
      INSERT INTO users (name, email, password)
      VALUES ($1, $2, $3)
      ON CONFLICT (email) DO NOTHING
      RETURNING id, name, email, role, created_at, updated_at
    `;
    const res = await pool.query(query, [name, email, hashedPassword]);
    return res.rows[0] || null;
  },

  async findByEmail(email: string): Promise<User | null> {
    const query = `SELECT * FROM users WHERE email = $1`;
    const res = await pool.query(query, [email]);
    return res.rows[0] || null;
  },

  async findById(id: number): Promise<SafeUser | null> {
    const query = `SELECT id, name, email, role, created_at, updated_at FROM users WHERE id = $1`;
    const res = await pool.query(query, [id]);
    return res.rows[0] || null;
  },

  async findAll(): Promise<UserWithDocumentCount[]> {
    const query = `
      SELECT u.id, u.name, u.email, u.role, u.created_at, u.updated_at,
             COUNT(d.id)::int AS document_count
      FROM users u
      LEFT JOIN documents d ON d.user_id = u.id
      GROUP BY u.id
      ORDER BY u.created_at DESC
    `;
    const res = await pool.query(query);
    return res.rows;
  },
};
