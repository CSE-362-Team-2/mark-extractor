import type { PoolClient } from "pg";
import { pool } from "../config/db.js";
import type { MarkRecord } from "../types/documentType.js";
import type { Semester, SemesterInput, Student } from "../types/semesterType.js";
import { HttpError } from "../utils/httpError.js";
import { DocumentModel } from "./documentModel.js";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const insertStudents = async (
  client: PoolClient,
  semesterId: string,
  students: Student[],
): Promise<void> => {
  const query = `
    INSERT INTO students (semester_id, position, class_roll, exam_roll, name)
    SELECT $1, position, class_roll, exam_roll, name
    FROM jsonb_to_recordset($2::jsonb) AS student(
      position int, class_roll text, exam_roll text, name text)
  `;
  const rows = students.map((student, position) => ({ ...student, position }));
  await client.query(query, [semesterId, JSON.stringify(rows)]);
};

const transaction = async <T>(fn: (client: PoolClient) => Promise<T>): Promise<T> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

export type RevalidatedDocument = {
  id: string;
  version: number;
  records: MarkRecord[];
};

export const SemesterModel = {
  // Null when it does not exist or belongs to someone else.
  async findOwned(id: string, userId: number): Promise<Semester | null> {
    if (!UUID.test(id)) return null;
    const query = `SELECT * FROM semesters WHERE id = $1 AND user_id = $2`;
    const res = await pool.query(query, [id, userId]);
    return res.rows[0] || null;
  },

  // With the courses, so the client can search them.
  async findAll(userId: number) {
    const query = `
      SELECT s.*,
             (SELECT COUNT(*)::int FROM students WHERE semester_id = s.id) AS student_count,
             COALESCE(
               (SELECT jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name)
                                 ORDER BY c.code)
                FROM courses c WHERE c.semester_id = s.id), '[]') AS courses
      FROM semesters s
      WHERE s.user_id = $1
      ORDER BY s.created_at DESC
    `;
    const res = await pool.query(query, [userId]);
    return res.rows;
  },

  async getStudents(semesterId: string): Promise<Student[]> {
    const query = `
      SELECT class_roll, exam_roll, name FROM students
      WHERE semester_id = $1 ORDER BY position
    `;
    const res = await pool.query(query, [semesterId]);
    return res.rows;
  },

  create: (
    userId: number,
    semester: SemesterInput,
    students: Student[],
  ): Promise<Semester> =>
    transaction(async (client) => {
      const res = await client.query(
        `INSERT INTO semesters (user_id, batch, year_of_study, semester_number, exam_year)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [
          userId,
          semester.batch,
          semester.year_of_study,
          semester.semester_number,
          semester.exam_year,
        ],
      );
      await insertStudents(client, res.rows[0].id, students);
      return res.rows[0];
    }),

  async update(id: string, semester: SemesterInput): Promise<void> {
    const query = `
      UPDATE semesters
      SET batch = $2, year_of_study = $3, semester_number = $4, exam_year = $5,
          updated_at = NOW()
      WHERE id = $1
    `;
    await pool.query(query, [
      id,
      semester.batch,
      semester.year_of_study,
      semester.semester_number,
      semester.exam_year,
    ]);
  },

  // Every roll is checked against the list, so the rows are saved with it.
  // Throws HttpError 409 when a marksheet changed since `documents` was read.
  replaceStudents: (
    id: string,
    students: Student[],
    documents: RevalidatedDocument[],
  ): Promise<void> =>
    transaction(async (client) => {
      const res = await client.query(
        `SELECT d.id, d.version FROM documents d JOIN courses c ON c.id = d.course_id
         WHERE c.semester_id = $1 AND d.status NOT IN ('error', 'cancelled')
         FOR UPDATE OF d`,
        [id],
      );
      const versions = new Map(res.rows.map((row) => [row.id, row.version]));
      if (
        versions.size !== documents.length ||
        documents.some((document) => versions.get(document.id) !== document.version)
      ) {
        throw new HttpError(
          409,
          512,
          "A marksheet of this semester changed in the meantime. Try again",
        );
      }
      await client.query(`DELETE FROM students WHERE semester_id = $1`, [id]);
      await insertStudents(client, id, students);
      for (const document of documents) {
        await client.query(`DELETE FROM records WHERE document_id = $1`, [document.id]);
        await DocumentModel.insertRecords(client, document.id, document.records);
        await client.query(
          `UPDATE documents SET version = version + 1, updated_at = NOW() WHERE id = $1`,
          [document.id],
        );
      }
      await client.query(`UPDATE semesters SET updated_at = NOW() WHERE id = $1`, [id]);
    }),

  // Returns the ids of the deleted documents, whose files must be deleted too.
  // Null while one of them is being read.
  remove: (table: "semesters" | "courses", id: string): Promise<string[] | null> =>
    transaction(async (client) => {
      // Locking the courses keeps new uploads out until this is done.
      const courses = await client.query(
        `SELECT id FROM courses WHERE ${table === "semesters" ? "semester_id" : "id"} = $1 FOR UPDATE`,
        [id],
      );
      const res = await client.query(
        `SELECT id, status FROM documents WHERE course_id = ANY($1) FOR UPDATE`,
        [courses.rows.map((row) => row.id)],
      );
      const active = ["queued", "processing", "cancelling"];
      if (res.rows.some((row) => active.includes(row.status))) return null;
      await client.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
      return res.rows.map((row) => row.id);
    }),
};
