import type { PoolClient } from "pg";
import { pool } from "../config/db.js";
import type {
  DocumentDetail,
  DocumentPage,
  DocumentRow,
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

    return {
      id: document.id,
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
      absent_codes: document.absent_codes,
      allow_fractions: document.allow_fractions,
      warnings: document.warnings,
      export_columns: document.export_columns,
      pages,
      records,
    };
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
