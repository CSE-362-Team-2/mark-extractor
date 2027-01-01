import type { PoolClient } from "pg";
import { pool } from "../config/db.js";
import type {
  Layout,
  MarkRecord,
  PageData,
} from "../types/documentType.js";
import { DocumentModel } from "./documentModel.js";

// Every function that takes a client runs inside DocumentModel.mutate.
export const RecordModel = {
  // Null when the document has no such page.
  async findPage(
    documentId: string,
    number: number,
  ): Promise<{ layout: Layout | null } | null> {
    const query = `
      SELECT layout FROM document_pages WHERE document_id = $1 AND number = $2
    `;
    const res = await pool.query(query, [documentId, number]);
    return res.rows[0] || null;
  },

  // One edit can change the issues of other rows, so all rows are saved together.
  async replaceAll(
    client: PoolClient,
    documentId: string,
    records: MarkRecord[],
  ): Promise<void> {
    await client.query(`DELETE FROM records WHERE document_id = $1`, [documentId]);
    await DocumentModel.insertRecords(client, documentId, records);
  },

  // The images stay the same, so width and height do too.
  async updatePages(
    client: PoolClient,
    documentId: string,
    pages: PageData[],
  ): Promise<void> {
    const query = `
      UPDATE document_pages AS old
      SET method = new.method, layout = new.layout, words = new.words,
          mark_candidates = new.mark_candidates, notes = new.notes
      FROM jsonb_to_recordset($2::jsonb) AS new(
        number int, method text, layout jsonb, words jsonb,
        mark_candidates jsonb, notes jsonb)
      WHERE old.document_id = $1 AND old.number = new.number
    `;
    await client.query(query, [documentId, JSON.stringify(pages)]);
  },

  async saveWarnings(
    client: PoolClient,
    documentId: string,
    warnings: string[],
  ): Promise<void> {
    const query = `UPDATE documents SET warnings = $2 WHERE id = $1`;
    await client.query(query, [documentId, JSON.stringify(warnings)]);
  },
};
