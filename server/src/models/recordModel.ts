import type { PoolClient } from "pg";
import { pool } from "../config/db.js";
import type {
  ExportColumn,
  Layout,
  MarkRecord,
  PageData,
} from "../types/documentType.js";
import type { ValidationSettings } from "../types/extractorType.js";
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

  async saveSettings(
    client: PoolClient,
    documentId: string,
    settings: ValidationSettings,
  ): Promise<void> {
    const query = `
      UPDATE documents
      SET max_mark = $2, absent_codes = $3, allow_fractions = $4
      WHERE id = $1
    `;
    await client.query(query, [
      documentId,
      settings.max_mark,
      JSON.stringify(settings.absent_codes),
      settings.allow_fractions,
    ]);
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

  async saveExportColumns(
    client: PoolClient,
    documentId: string,
    columns: ExportColumn[],
  ): Promise<void> {
    const query = `UPDATE documents SET export_columns = $2 WHERE id = $1`;
    await client.query(query, [documentId, JSON.stringify(columns)]);
  },

  // Corrected export values belong to rows that no longer exist.
  async removeOverrides(
    client: PoolClient,
    documentId: string,
    rowIds: string[],
  ): Promise<void> {
    const query = `
      UPDATE documents SET export_overrides = export_overrides - $2::text[]
      WHERE id = $1
    `;
    await client.query(query, [documentId, rowIds]);
  },

  async clearOverrides(client: PoolClient, documentId: string): Promise<void> {
    const query = `UPDATE documents SET export_overrides = '{}' WHERE id = $1`;
    await client.query(query, [documentId]);
  },
};
