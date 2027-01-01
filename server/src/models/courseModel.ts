import { pool } from "../config/db.js";
import type { Course, CourseInput } from "../types/semesterType.js";
import { HttpError } from "../utils/httpError.js";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const uniqueCode = async <T>(query: Promise<T>): Promise<T> => {
  try {
    return await query;
  } catch (error) {
    if ((error as { code?: string }).code !== "23505") throw error;
    throw new HttpError(409, 525, "This semester already has a course with this code");
  }
};

export const CourseModel = {
  // Null when it does not exist or belongs to someone else.
  async findOwned(id: string, userId: number): Promise<Course | null> {
    if (!UUID.test(id)) return null;
    const query = `
      SELECT c.* FROM courses c JOIN semesters s ON s.id = c.semester_id
      WHERE c.id = $1 AND s.user_id = $2
    `;
    const res = await pool.query(query, [id, userId]);
    return res.rows[0] || null;
  },

  async findBySemester(semesterId: string): Promise<Course[]> {
    const query = `SELECT * FROM courses WHERE semester_id = $1 ORDER BY code`;
    const res = await pool.query(query, [semesterId]);
    return res.rows;
  },

  // The rolls a marksheet of this course may contain: exam rolls, class rolls.
  async getRosters(courseId: string): Promise<[string[], string[]]> {
    const query = `
      SELECT s.exam_roll, s.class_roll
      FROM students s JOIN courses c ON c.semester_id = s.semester_id
      WHERE c.id = $1
    `;
    const { rows } = await pool.query(query, [courseId]);
    return [
      rows.map((row) => row.exam_roll),
      rows.map((row) => row.class_roll).filter(Boolean),
    ];
  },

  async create(semesterId: string, course: CourseInput): Promise<Course> {
    const query = `
      INSERT INTO courses (semester_id, code, name, type, credit)
      VALUES ($1, $2, $3, $4, $5) RETURNING *
    `;
    const { code, name, type, credit } = course;
    const res = await uniqueCode(
      pool.query(query, [semesterId, code, name, type, credit]),
    );
    return res.rows[0];
  },

  // False when the type would change although marksheets were uploaded.
  async update(id: string, course: CourseInput): Promise<boolean> {
    const query = `
      UPDATE courses
      SET code = $2, name = $3, type = $4, credit = $5, updated_at = NOW()
      WHERE id = $1
        AND (type = $4 OR NOT EXISTS (SELECT 1 FROM documents WHERE course_id = $1))
    `;
    const { code, name, type, credit } = course;
    const res = await uniqueCode(pool.query(query, [id, code, name, type, credit]));
    return res.rowCount === 1;
  },
};
