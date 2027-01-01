import bcrypt from "bcryptjs";
import { Pool } from "pg";
import { storage } from "../utils/storage.js";
import { env } from "./env.js";

export const pool = new Pool({
  host: env.db.host,
  port: env.db.port,
  database: env.db.name,
  user: env.db.user,
  password: env.db.password,
});

// An idle client losing its connection must not take the whole server down.
pool.on("error", (err) => console.error("Idle database client error:", err));

const usersQuery = `
  CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
`;

const semestersQuery = `
  CREATE TABLE IF NOT EXISTS semesters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    batch VARCHAR(20) NOT NULL,
    year_of_study SMALLINT NOT NULL CHECK (year_of_study BETWEEN 1 AND 4),
    semester_number SMALLINT NOT NULL CHECK (semester_number IN (1, 2)),
    exam_year SMALLINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS semesters_user_created_idx
    ON semesters (user_id, created_at DESC);
`;

const studentsQuery = `
  CREATE TABLE IF NOT EXISTS students (
    semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
    exam_roll VARCHAR(16) NOT NULL,
    class_roll TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL,
    PRIMARY KEY (semester_id, exam_roll)
  );
`;

const coursesQuery = `
  CREATE TABLE IF NOT EXISTS courses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
    code VARCHAR(20) NOT NULL,
    name VARCHAR(120) NOT NULL,
    type VARCHAR(10) NOT NULL CHECK (type IN ('theory', 'lab', 'viva')),
    credit DOUBLE PRECISION NOT NULL CHECK (credit > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (semester_id, code)
  );
`;

// A document is one marksheet of a course. Its slot says which one.
const documentsQuery = `
  CREATE TABLE IF NOT EXISTS documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    slot VARCHAR(20) NOT NULL CHECK (
      slot IN ('viva', 'tutorial', 'final', 'examiner1', 'examiner2', 'examiner3')
    ),
    filename VARCHAR(255) NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'queued' CHECK (
      status IN ('queued', 'processing', 'cancelling', 'cancelled', 'ready', 'error')
    ),
    progress TEXT NOT NULL DEFAULT '',
    error TEXT,
    force_ocr BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 0,
    max_mark DOUBLE PRECISION NOT NULL,
    warnings JSONB NOT NULL DEFAULT '[]',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (course_id, slot)
  );
`;

const documentPagesQuery = `
  CREATE TABLE IF NOT EXISTS document_pages (
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    method VARCHAR(50) NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    layout JSONB,
    words JSONB NOT NULL DEFAULT '[]',
    mark_candidates JSONB NOT NULL DEFAULT '[]',
    notes JSONB NOT NULL DEFAULT '[]',
    PRIMARY KEY (document_id, number)
  );
`;

const recordsQuery = `
  CREATE TABLE IF NOT EXISTS records (
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    position INTEGER NOT NULL,
    page INTEGER NOT NULL,
    roll TEXT NOT NULL DEFAULT '',
    mark TEXT NOT NULL DEFAULT '',
    raw_roll TEXT NOT NULL DEFAULT '',
    raw_mark TEXT NOT NULL DEFAULT '',
    box JSONB NOT NULL,
    method VARCHAR(50) NOT NULL,
    confidence DOUBLE PRECISION NOT NULL DEFAULT 1,
    max_mark DOUBLE PRECISION,
    reviewed BOOLEAN NOT NULL DEFAULT FALSE,
    issues JSONB NOT NULL DEFAULT '[]',
    PRIMARY KEY (document_id, id)
  );
`;

// Before semesters existed, a document belonged to a user only. Those documents
// have no course to move to, so their tables are created again.
const removeStandaloneDocuments = async () => {
  const columns = await pool.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = 'documents'`,
  );
  const names = columns.rows.map((row) => row.column_name);
  if (!names.length || names.includes("course_id")) return;
  const old = await pool.query(`SELECT id FROM documents`);
  await pool.query(`DROP TABLE records, document_pages, documents`);
  for (const { id } of old.rows) await storage.deleteDocument(id);
  console.log(`Removed ${old.rows.length} documents of the old standalone library`);
};

const seedAdmin = async () => {
  const { email, password } = env.admin;
  if (!email || !password) return;
  const hashedPassword = await bcrypt.hash(password, 10);
  await pool.query(
    `INSERT INTO users (name, email, password, role)
     VALUES ('Administrator', $1, $2, 'admin')
     ON CONFLICT (email) DO NOTHING`,
    [email.toLowerCase(), hashedPassword],
  );
};

export const initDb = async () => {
  await pool.query(usersQuery);
  await pool.query(semestersQuery);
  await pool.query(studentsQuery);
  await pool.query(coursesQuery);
  await removeStandaloneDocuments();
  await pool.query(documentsQuery);
  await pool.query(documentPagesQuery);
  await pool.query(recordsQuery);
  await seedAdmin();
  console.log("Database initialized successfully");
};

// Extraction jobs live in memory, so none can survive a server restart.
export const failInterruptedDocuments = async () => {
  await pool.query(
    `UPDATE documents
     SET status = 'error',
         progress = 'Extraction interrupted',
         error = 'The server stopped before extraction finished. Please upload this file again.',
         updated_at = NOW()
     WHERE status IN ('queued', 'processing', 'cancelling')`,
  );
};
