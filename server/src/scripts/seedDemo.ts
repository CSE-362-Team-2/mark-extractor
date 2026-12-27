// Recreates the demo accounts and two ready documents. Fictional data only.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { initDb, pool } from "../config/db.js";
import { env } from "../config/env.js";
import type { MarkRecord, PageData } from "../types/documentType.js";
import type { UserRole } from "../types/userType.js";
import { storage } from "../utils/storage.js";

const DEMO_EMAIL = "demo@example.com";
const DEMO_PASSWORD = "demo12345";
const ADMIN_EMAIL = "admin@example.com";
const ADMIN_PASSWORD = "admin12345";
const FILENAMES = ["demo-review.pdf", "demo-export.pdf"];

const fixtures = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../tests/fixtures/demo",
);

type Fixture = {
  warnings: string[];
  pages: (PageData & { width: number; height: number })[];
  records: MarkRecord[];
};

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

const seedDocument = async (
  userId: number,
  filename: string,
  fixture: Fixture,
) => {
  const res = await pool.query(
    `INSERT INTO documents (user_id, filename, mime_type, status, progress, version, warnings)
     VALUES ($1, $2, 'application/pdf', 'ready',
             'Extraction complete. Review your results.', 1, $3)
     RETURNING id`,
    [userId, filename, JSON.stringify(fixture.warnings)],
  );
  const id: string = res.rows[0].id;

  await storage.saveSource(
    id,
    filename,
    await readFile(path.join(fixtures, "source.pdf")),
  );
  for (const page of fixture.pages) {
    await storage.savePage(
      id,
      page.number,
      await readFile(path.join(fixtures, `page-${page.number}.png`)),
    );
    await pool.query(
      `INSERT INTO document_pages
         (document_id, number, method, width, height, layout, words, mark_candidates, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        page.number,
        page.method,
        page.width,
        page.height,
        JSON.stringify(page.layout),
        JSON.stringify(page.words),
        JSON.stringify(page.mark_candidates),
        JSON.stringify(page.notes),
      ],
    );
  }
  for (const [position, record] of fixture.records.entries()) {
    await pool.query(
      `INSERT INTO records
         (document_id, id, position, page, roll, mark, raw_roll, raw_mark, box,
          method, confidence, max_mark, reviewed, issues)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        id,
        record.id,
        position,
        record.page,
        record.roll,
        record.mark,
        record.raw_roll,
        record.raw_mark,
        JSON.stringify(record.box),
        record.method,
        record.confidence,
        record.max_mark,
        record.reviewed,
        JSON.stringify(record.issues),
      ],
    );
  }
  console.log(`Seeded ${filename} (${id})`);
};

const seed = async () => {
  if (env.isProduction) {
    throw new Error("The demo accounts have public passwords: not for production");
  }
  await initDb();

  const old = await pool.query(
    `SELECT d.id FROM documents d JOIN users u ON u.id = d.user_id WHERE u.email = $1`,
    [DEMO_EMAIL],
  );
  for (const { id } of old.rows) await storage.deleteDocument(id);
  await pool.query(
    `DELETE FROM documents WHERE user_id = (SELECT id FROM users WHERE email = $1)`,
    [DEMO_EMAIL],
  );

  const userId = await upsertUser("Demo Teacher", DEMO_EMAIL, DEMO_PASSWORD, "user");
  await upsertUser("Demo Admin", ADMIN_EMAIL, ADMIN_PASSWORD, "admin");

  const fixture: Fixture = JSON.parse(
    await readFile(path.join(fixtures, "document.json"), "utf8"),
  );
  for (const filename of FILENAMES) {
    await seedDocument(userId, filename, fixture);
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
