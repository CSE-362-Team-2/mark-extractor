import type { PoolClient } from "pg";
import { pool } from "../config/db.js";
import type {
  DocumentDetail,
  DocumentPage,
  DocumentRow,
  DocumentSummary,
  MarkRecord,
  PageData,
  RecordStatus,
} from "../types/documentType.js";
import { HttpError } from "../utils/httpError.js";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const recordStatus = (record: MarkRecord): RecordStatus => {
  if (record.issues.length) return "Needs review";
  return record.reviewed ? "Reviewed" : "Ready";
};

// Throws HttpError 409 when it is not ready, or `version` is not the current one.
export const assertEditable = (document: DocumentRow, version: number): void => {
  if (document.status !== "ready") {
    throw new HttpError(
      409,
      301,
      "Wait for extraction to finish before editing or exporting",
    );
  }
  if (document.version !== version) {
    throw new HttpError(
      409,
      302,
      "This document changed in another tab. Refresh it before saving your changes",
    );
  }
};

export const DocumentModel = {
  // Null when the document does not exist or belongs to someone else.
  async findOwned(id: string, userId: number): Promise<DocumentRow | null> {
    if (!UUID.test(id)) return null;
    const query = `SELECT * FROM documents WHERE id = $1 AND user_id = $2`;
    const res = await pool.query(query, [id, userId]);
    return res.rows[0] || null;
  },

  async getRecords(id: string): Promise<MarkRecord[]> {
    const query = `
      SELECT id, page, roll, mark, raw_roll, raw_mark, box, method,
             confidence, max_mark, reviewed, issues
      FROM records
      WHERE document_id = $1
      ORDER BY position
    `;
    const res = await pool.query(query, [id]);
    return res.rows;
  },

  // Includes every word on the page: for extractor calls, not for responses.
  async getPageData(id: string): Promise<PageData[]> {
    const query = `
      SELECT number, method, words, layout, mark_candidates, notes
      FROM document_pages
      WHERE document_id = $1
      ORDER BY number
    `;
    const res = await pool.query(query, [id]);
    return res.rows;
  },

  async getDetail(id: string, userId: number): Promise<DocumentDetail | null> {
    const document = await this.findOwned(id, userId);
    if (!document) return null;

    const pagesQuery = `
      SELECT number, method, width, height, layout, mark_candidates, notes
      FROM document_pages
      WHERE document_id = $1
      ORDER BY number
    `;
    const pages: DocumentPage[] = (await pool.query(pagesQuery, [id])).rows;
    const records = (await this.getRecords(id)).map((record) => ({
      ...record,
      status: recordStatus(record),
    }));

    const course = (
      await pool.query(`SELECT semester_id, code, name FROM courses WHERE id = $1`, [
        document.course_id,
      ])
    ).rows[0];
    if (!course) return null;

    return {
      id: document.id,
      course_id: document.course_id,
      slot: document.slot,
      semester_id: course.semester_id,
      course: { code: course.code, name: course.name },
      filename: document.filename,
      status: document.status,
      progress: document.progress,
      error: document.error,
      version: document.version,
      page_count: pages.length,
      row_count: records.length,
      review_count: records.filter((r) => r.issues.length > 0).length,
      verified_count: records.filter((r) => r.status === "Reviewed").length,
      created_at: document.created_at,
      updated_at: document.updated_at,
      max_mark: document.max_mark,
      warnings: document.warnings,
      pages,
      records,
    };
  },

  // The marksheets of some courses, for lists and progress.
  async findByCourses(courseIds: string[]): Promise<DocumentSummary[]> {
    const query = `
      SELECT d.id, d.course_id, d.slot, d.filename, d.status, d.progress, d.error,
             d.version,
             (SELECT COUNT(*)::int FROM document_pages p
              WHERE p.document_id = d.id) AS page_count,
             (SELECT COUNT(*)::int FROM records r
              WHERE r.document_id = d.id) AS row_count,
             (SELECT COUNT(*)::int FROM records r
              WHERE r.document_id = d.id
                AND jsonb_array_length(r.issues) > 0) AS review_count,
             d.created_at, d.updated_at
      FROM documents d
      WHERE d.course_id = ANY($1)
    `;
    const res = await pool.query(query, [courseIds]);
    return res.rows;
  },

  // Roll and mark of every row, grouped by document.
  async getMarks(
    documentIds: string[],
  ): Promise<Map<string, { roll: string; mark: string }[]>> {
    const query = `
      SELECT document_id, roll, mark FROM records
      WHERE document_id = ANY($1) ORDER BY position
    `;
    const res = await pool.query(query, [documentIds]);
    const marks = new Map<string, { roll: string; mark: string }[]>();
    for (const { document_id, roll, mark } of res.rows) {
      const rows = marks.get(document_id) ?? [];
      rows.push({ roll, mark });
      marks.set(document_id, rows);
    }
    return marks;
  },

  async hasPage(id: string, number: number): Promise<boolean> {
    if (!Number.isInteger(number) || number < 1 || number > 1000) return false;
    const query = `SELECT 1 FROM document_pages WHERE document_id = $1 AND number = $2`;
    const res = await pool.query(query, [id, number]);
    return res.rows.length > 0;
  },

  // Takes the place of an older document in the same slot, whose id is returned
  // so that its files can be deleted. Throws HttpError 409 while that one is active.
  async create(
    document: Pick<
      DocumentRow,
      | "id"
      | "user_id"
      | "course_id"
      | "slot"
      | "filename"
      | "mime_type"
      | "force_ocr"
      | "max_mark"
    >,
    replace: boolean,
  ): Promise<string | null> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // Two uploads to the same course wait for each other here.
      await client.query(`SELECT 1 FROM courses WHERE id = $1 FOR UPDATE`, [
        document.course_id,
      ]);
      const res = await client.query(
        `SELECT id, status FROM documents WHERE course_id = $1 AND slot = $2 FOR UPDATE`,
        [document.course_id, document.slot],
      );
      const old: Pick<DocumentRow, "id" | "status"> | undefined = res.rows[0];
      if (old && !replace) {
        throw new HttpError(
          409,
          308,
          "This marksheet was already uploaded. Confirm that you want to replace it",
        );
      }
      if (old && ["queued", "processing", "cancelling"].includes(old.status)) {
        throw new HttpError(
          409,
          311,
          "Cancel the extraction of the current file before replacing it",
        );
      }
      if (old) await client.query(`DELETE FROM documents WHERE id = $1`, [old.id]);
      await client.query(
        `INSERT INTO documents
           (id, user_id, course_id, slot, filename, mime_type, force_ocr, max_mark, progress)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Waiting for the extraction service…')`,
        [
          document.id,
          document.user_id,
          document.course_id,
          document.slot,
          document.filename,
          document.mime_type,
          document.force_ocr,
          document.max_mark,
        ],
      );
      await client.query("COMMIT");
      return old?.id ?? null;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  // False while it is active. Pages and records go with it (ON DELETE CASCADE).
  async remove(id: string): Promise<boolean> {
    const query = `
      DELETE FROM documents
      WHERE id = $1 AND status NOT IN ('queued', 'processing', 'cancelling')
    `;
    const res = await pool.query(query, [id]);
    return res.rowCount === 1;
  },

  // The extraction job. Each step checks the status in the same statement, so a
  // cancel request and the job itself cannot overwrite each other.

  // Null when the document is no longer waiting.
  async startExtraction(id: string): Promise<DocumentRow | null> {
    const query = `
      UPDATE documents
      SET status = 'processing', progress = 'Opening document…', updated_at = NOW()
      WHERE id = $1 AND status = 'queued'
      RETURNING *
    `;
    const res = await pool.query(query, [id]);
    return res.rows[0] || null;
  },

  async setProgress(id: string, progress: string): Promise<void> {
    const query = `
      UPDATE documents SET progress = $2, updated_at = NOW()
      WHERE id = $1 AND status = 'processing'
    `;
    await pool.query(query, [id, progress]);
  },

  // A waiting job stops now, a running one once its request is closed.
  // False when there is nothing to cancel.
  async requestCancel(id: string): Promise<boolean> {
    const query = `
      UPDATE documents
      SET status = CASE status WHEN 'queued' THEN 'cancelled' ELSE 'cancelling' END,
          progress = CASE status WHEN 'queued' THEN 'Extraction cancelled.'
                                 ELSE 'Cancelling extraction…' END,
          updated_at = NOW()
      WHERE id = $1 AND status IN ('queued', 'processing', 'cancelling')
    `;
    const res = await pool.query(query, [id]);
    return res.rowCount === 1;
  },

  async markCancelled(id: string): Promise<void> {
    const query = `
      UPDATE documents
      SET status = 'cancelled', progress = 'Extraction cancelled.', updated_at = NOW()
      WHERE id = $1
    `;
    await pool.query(query, [id]);
  },

  async markFailed(id: string, error: string): Promise<void> {
    const query = `
      UPDATE documents
      SET status = 'error', progress = 'Could not extract this document.',
          error = $2, updated_at = NOW()
      WHERE id = $1
    `;
    await pool.query(query, [id, error]);
  },

  // False when it was cancelled in the meantime: then nothing is saved.
  async completeExtraction(
    id: string,
    pages: (PageData & DocumentPage)[],
    records: MarkRecord[],
    warnings: string[],
  ): Promise<boolean> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const res = await client.query(
        `UPDATE documents
         SET status = 'ready', progress = 'Extraction complete. Review your results.',
             version = 1, warnings = $2, updated_at = NOW()
         WHERE id = $1 AND status = 'processing'`,
        [id, JSON.stringify(warnings)],
      );
      if (res.rowCount === 1) {
        await this.insertPages(client, id, pages);
        await this.insertRecords(client, id, records);
      }
      await client.query("COMMIT");
      return res.rowCount === 1;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  async insertPages(
    client: PoolClient,
    id: string,
    pages: (PageData & DocumentPage)[],
  ): Promise<void> {
    const query = `
      INSERT INTO document_pages
        (document_id, number, method, width, height, layout, words, mark_candidates, notes)
      SELECT $1, number, method, width, height, layout, words, mark_candidates, notes
      FROM jsonb_to_recordset($2::jsonb) AS page(
        number int, method text, width int, height int,
        layout jsonb, words jsonb, mark_candidates jsonb, notes jsonb)
    `;
    await client.query(query, [id, JSON.stringify(pages)]);
  },

  // Keeps the order of the array in `position`.
  async insertRecords(
    client: PoolClient,
    id: string,
    records: MarkRecord[],
  ): Promise<void> {
    const query = `
      INSERT INTO records
        (document_id, id, position, page, roll, mark, raw_roll, raw_mark, box,
         method, confidence, max_mark, reviewed, issues)
      SELECT $1, id, position, page, roll, mark, raw_roll, raw_mark, box,
             method, confidence, max_mark, reviewed, issues
      FROM jsonb_to_recordset($2::jsonb) AS record(
        id text, position int, page int, roll text, mark text,
        raw_roll text, raw_mark text, box jsonb, method text,
        confidence double precision, max_mark double precision,
        reviewed boolean, issues jsonb)
    `;
    const rows = records.map((record, position) => ({ ...record, position }));
    await client.query(query, [id, JSON.stringify(rows)]);
  },

  // Runs `fn` in a transaction with the document row locked, then increments
  // the version. Throws HttpError 404 (not found) or 409 (not ready, stale).
  // Never call the extractor inside `fn`: call it first, with the version read.
  async mutate(
    id: string,
    userId: number,
    version: number,
    fn: (client: PoolClient, document: DocumentRow) => Promise<void>,
  ): Promise<DocumentDetail> {
    if (!UUID.test(id)) throw new HttpError(404, 300, "Document not found");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const res = await client.query(
        `SELECT * FROM documents WHERE id = $1 AND user_id = $2 FOR UPDATE`,
        [id, userId],
      );
      const document: DocumentRow | undefined = res.rows[0];
      if (!document) throw new HttpError(404, 300, "Document not found");
      assertEditable(document, version);
      await fn(client, document);
      await client.query(
        `UPDATE documents SET version = version + 1, updated_at = NOW() WHERE id = $1`,
        [id],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    const detail = await this.getDetail(id, userId);
    if (!detail) throw new HttpError(404, 300, "Document not found");
    return detail;
  },
};
