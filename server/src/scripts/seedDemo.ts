// Recreates the demo accounts and one semester. Fictional data only.
// The marksheets are read by the extractor, so it must be running.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { initDb, pool } from "../config/db.js";
import { env } from "../config/env.js";
import { CourseModel } from "../models/courseModel.js";
import { DocumentModel } from "../models/documentModel.js";
import { SemesterModel } from "../models/semesterModel.js";
import type { Course, CourseInput, Slot } from "../types/semesterType.js";
import type { UserRole } from "../types/userType.js";
import { extractionQueue } from "../utils/extractionQueue.js";
import { parseSlot } from "../utils/marks.js";
import { storage } from "../utils/storage.js";

const DEMO_EMAIL = "demo@example.com";
const DEMO_PASSWORD = "demo12345";
const ADMIN_EMAIL = "admin@example.com";
const ADMIN_PASSWORD = "admin12345";

const fixtures = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../tests/fixtures",
);

const NAMES = [
  "Amina Example", "Borhan Sample", "Chitra Placeholder", "Dawud Fictional",
  "Esha Invented", "Farid Madeup", "Gita Imaginary", "Hasan Pretend",
  "Ila Testcase", "Jamil Mockup", "Kona Specimen", "Liton Dummy",
];
const STUDENTS = NAMES.map((name, index) => ({
  class_roll: String(301 + index),
  exam_roll: String(1001 + index),
  name,
}));

type Sheet = { filename: string; data: Buffer };

const marks = (filename: string, values: (number | string)[]): Sheet => ({
  filename,
  data: Buffer.from(
    ["Exam Roll,Total", ...values.map((mark, i) => `${1001 + i},${mark}`)].join("\n"),
  ),
});

// CSE-301 is complete. In CSE-303, two students still need a 3rd examiner.
const courses = async (): Promise<[CourseInput, Partial<Record<Slot, Sheet>>][]> => [
  [
    { code: "CSE-300", name: "Viva-Voce", type: "viva", credit: 1 },
    { viva: marks("viva.csv", [82, 75, 68, 55, 71, 90, 48, 79, 62, 70, 85, 41]) },
  ],
  [
    { code: "CSE-301", name: "Economics", type: "theory", credit: 3 },
    {
      tutorial: marks("economics-tutorial.csv", [37, 36, 35, 34, 30, 39, 22, 33, 28, 31, 38, 20]),
      examiner1: marks("economics-1st.csv", [48, 50, 41, 30, 44, 55, 25, 46, 38, 42, 52, 18]),
      examiner2: marks("economics-2nd.csv", [45, 34, 40, 33, 42, 56, 28, 44, 36.5, 40, 50, 21]),
      examiner3: {
        filename: "economics-3rd.csv",
        data: Buffer.from("Exam Roll,Total\n1002,42\n"),
      },
    },
  ],
  [
    { code: "CSE-303", name: "Computer Graphics", type: "theory", credit: 3 },
    {
      tutorial: {
        filename: "graphics-tutorial.pdf",
        data: await readFile(path.join(fixtures, "two-pages.pdf")),
      },
      examiner1: marks("graphics-1st.csv", [50, 52, 38, 31, 45, 57, 24, 49, 35, 44, 51, 15]),
      examiner2: marks("graphics-2nd.csv", [47, 50, 22, 30, 41, 55, 26, 33, 37, 43, 53, 17]),
    },
  ],
  [
    { code: "CSE-304", name: "Computer Graphics Lab", type: "lab", credit: 1 },
    {
      tutorial: marks("graphics-lab-tutorial.csv", [52, 50, 47, 40, 49, 57, 35, 51, 44, 48, 55, 30]),
      final: marks("graphics-lab-final.csv", [35, 33, 30, 25, 32, 38, 20, 34, 28, 31, 37, "AB"]),
    },
  ],
];

// Keeps an existing row, so sessions stay valid when the seed is re-run.
const upsertUser = async (
  name: string,
  email: string,
  password: string,
  role: UserRole,
): Promise<number> => {
  const res = await pool.query(
    `INSERT INTO users (name, email, password, role)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO UPDATE
       SET password = EXCLUDED.password, role = EXCLUDED.role, updated_at = NOW()
     RETURNING id`,
    [name, email, await bcrypt.hash(password, 10), role],
  );
  return res.rows[0].id;
};

const seedMarksheet = async (
  userId: number,
  course: Course,
  slot: Slot,
  { filename, data }: Sheet,
) => {
  const id = randomUUID();
  await storage.saveSource(id, filename, data);
  await DocumentModel.create(
    {
      id,
      user_id: userId,
      course_id: course.id,
      slot,
      filename,
      mime_type: filename.endsWith(".pdf") ? "application/pdf" : "text/csv",
      force_ocr: false,
      max_mark: parseSlot(course.type, slot).max_mark,
    },
    false,
  );
  extractionQueue.add(id, "");
  for (;;) {
    const document = await DocumentModel.findOwned(id, userId);
    if (document?.status === "ready") break;
    if (!document || document.status === "error") {
      throw new Error(`${filename}: ${document?.error ?? "disappeared"}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  console.log(`Seeded ${course.code} ${slot}`);
};

const seed = async () => {
  if (env.isProduction) {
    throw new Error("The demo accounts have public passwords: not for production");
  }
  await initDb();

  const userId = await upsertUser("Demo Teacher", DEMO_EMAIL, DEMO_PASSWORD, "user");
  await upsertUser("Demo Admin", ADMIN_EMAIL, ADMIN_PASSWORD, "admin");

  const old = await pool.query(`SELECT id FROM documents WHERE user_id = $1`, [userId]);
  await pool.query(`DELETE FROM semesters WHERE user_id = $1`, [userId]);
  for (const { id } of old.rows) await storage.deleteDocument(id);

  const semester = await SemesterModel.create(
    userId,
    { batch: "53", year_of_study: 3, semester_number: 1, exam_year: 2025 },
    STUDENTS,
  );
  for (const [input, sheets] of await courses()) {
    const course = await CourseModel.create(semester.id, input);
    for (const [slot, sheet] of Object.entries(sheets)) {
      await seedMarksheet(userId, course, slot as Slot, sheet);
    }
  }
  console.log(`User:  ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  console.log(`Admin: ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
};

try {
  await seed();
} catch (error) {
  console.error("Seeding failed:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
