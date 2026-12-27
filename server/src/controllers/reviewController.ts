import { randomUUID } from "node:crypto";
import type { Context } from "hono";
import { assertEditable, DocumentModel } from "../models/documentModel.js";
import { RecordModel } from "../models/recordModel.js";
import type {
  Box,
  DocumentRow,
  ExportColumn,
  MarkRecord,
  PageData,
} from "../types/documentType.js";
import type { PageImage } from "../types/extractorType.js";
import type { AuthEnv } from "../types/userType.js";
import { extractorClient, ExtractorError } from "../utils/extractorClient.js";
import { HttpError } from "../utils/httpError.js";
import {
  parseBody,
  parseLayout,
  parsePage,
  parseRow,
  parseScope,
  parseSettings,
  parseVersion,
} from "../utils/reviewInput.js";
import { storage } from "../utils/storage.js";

type ReviewContext = Context<AuthEnv>;

// Every change follows the same steps: read, ask the extractor, then write in
// DocumentModel.mutate. It checks the version again, so a change made in the
// meantime gives 409 instead of being overwritten.

const editableDocument = async (
  c: ReviewContext,
  version: number,
): Promise<DocumentRow> => {
  const id = c.req.param("id") ?? "";
  const document = await DocumentModel.findOwned(id, c.get("user").id);
  if (!document) throw new HttpError(404, 300, "Document not found");
  assertEditable(document, version);
  return document;
};

const rowNotFound = () => new HttpError(404, 356, "Row not found");
const pageNotFound = () => new HttpError(404, 355, "Page not found");

const fromExtractor = async <T>(call: Promise<T>): Promise<T> => {
  try {
    return await call;
  } catch (error) {
    if (error instanceof ExtractorError && error.status < 500) {
      throw new HttpError(422, 364, error.message);
    }
    // Unreachable, failed, or stopped halfway through its answer.
    console.error("Extractor error:", error);
    throw new HttpError(
      503,
      365,
      "The extraction service is unavailable. Nothing was changed. Try again shortly",
    );
  }
};

const validated = (
  records: MarkRecord[],
  { max_mark, absent_codes, allow_fractions }: DocumentRow,
): Promise<MarkRecord[]> =>
  fromExtractor(
    extractorClient.validate({ records, max_mark, absent_codes, allow_fractions }),
  );

// PATCH /api/documents/:id/rows/:rowId
export const updateRow = async (c: ReviewContext) => {
  const body = await parseBody(c.req.json());
  const version = parseVersion(body);
  const values = parseRow(body);
  const document = await editableDocument(c, version);

  const rowId = c.req.param("rowId");
  const records = await DocumentModel.getRecords(document.id);
  const row = records.find((record) => record.id === rowId);
  if (!row) throw rowNotFound();
  Object.assign(row, values);

  const saved = await validated(records, document);
  const detail = await DocumentModel.mutate(
    document.id,
    document.user_id,
    version,
    (client) => RecordModel.replaceAll(client, document.id, saved),
  );
  return c.json({ document: detail }, 200);
};

// POST /api/documents/:id/rows
export const addRow = async (c: ReviewContext) => {
  const body = await parseBody(c.req.json());
  const version = parseVersion(body);
  const number = parsePage(body);
  const values = parseRow(body);
  const document = await editableDocument(c, version);

  const page = await RecordModel.findPage(document.id, number);
  if (!page) throw pageNotFound();
  const records = await DocumentModel.getRecords(document.id);
  records.push({
    ...values,
    id: `manual-${randomUUID()}`,
    page: number,
    raw_roll: "",
    raw_mark: "",
    box: [0, 0, 1, 1],
    method: "Manual",
    confidence: 1,
    max_mark: page.layout?.max_mark ?? null,
    issues: [],
  });

  const saved = await validated(records, document);
  const detail = await DocumentModel.mutate(
    document.id,
    document.user_id,
    version,
    (client) => RecordModel.replaceAll(client, document.id, saved),
  );
  return c.json({ document: detail }, 201);
};

// DELETE /api/documents/:id/rows/:rowId
export const deleteRow = async (c: ReviewContext) => {
  const version = parseVersion(await parseBody(c.req.json()));
  const document = await editableDocument(c, version);

  const rowId = c.req.param("rowId") ?? "";
  const records = await DocumentModel.getRecords(document.id);
  const remaining = records.filter((record) => record.id !== rowId);
  if (remaining.length === records.length) throw rowNotFound();

  const saved = await validated(remaining, document);
  const detail = await DocumentModel.mutate(
    document.id,
    document.user_id,
    version,
    async (client) => {
      await RecordModel.replaceAll(client, document.id, saved);
      await RecordModel.removeOverrides(client, document.id, [rowId]);
    },
  );
  return c.json({ document: detail }, 200);
};

// PATCH /api/documents/:id/settings
export const updateSettings = async (c: ReviewContext) => {
  const body = await parseBody(c.req.json());
  const version = parseVersion(body);
  const change = parseSettings(body);
  const document = await editableDocument(c, version);

  const updated = { ...document, ...change };
  const records = await DocumentModel.getRecords(document.id);
  const saved = await validated(records, updated);
  const detail = await DocumentModel.mutate(
    document.id,
    document.user_id,
    version,
    async (client) => {
      await RecordModel.saveSettings(client, document.id, updated);
      await RecordModel.replaceAll(client, document.id, saved);
    },
  );
  return c.json({ document: detail }, 200);
};

const readPageImage = async (id: string, number: number): Promise<PageImage> => {
  try {
    return { number, data: await storage.readPage(id, number) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    throw new HttpError(404, 313, "The stored file is missing");
  }
};

// The exported Roll and Marks columns follow the columns that were read.
const withNewRegions = (
  columns: ExportColumn[],
  pages: PageData[],
): ExportColumn[] =>
  columns.map((column) => {
    const { source } = column;
    if (source === "region") return column;
    const regions: Record<string, Box> = {};
    for (const { number, layout } of pages) {
      if (!layout) continue;
      const [left, right] = layout[source];
      regions[String(number)] = [left, layout.top, right, layout.bottom];
    }
    return { ...column, regions };
  });

// POST /api/documents/:id/reextract
export const reextract = async (c: ReviewContext) => {
  const body = await parseBody(c.req.json());
  const version = parseVersion(body);
  const page = parsePage(body);
  const scope = parseScope(body);
  const layout = scope === "auto" ? null : parseLayout(body);
  const document = await editableDocument(c, version);

  const pages = await DocumentModel.getPageData(document.id);
  if (!pages.some(({ number }) => number === page)) throw pageNotFound();
  const records = await DocumentModel.getRecords(document.id);
  const images = await Promise.all(
    pages.map(({ number }) => readPageImage(document.id, number)),
  );

  const { warnings, max_mark, absent_codes, allow_fractions } = document;
  const result = await fromExtractor(
    extractorClient.reextract(
      {
        pages,
        records,
        warnings,
        page,
        scope,
        layout,
        max_mark,
        absent_codes,
        allow_fractions,
      },
      images,
    ),
  );

  const detail = await DocumentModel.mutate(
    document.id,
    document.user_id,
    version,
    async (client, { export_columns }) => {
      await RecordModel.updatePages(client, document.id, result.pages);
      await RecordModel.replaceAll(client, document.id, result.records);
      await RecordModel.saveWarnings(client, document.id, result.warnings);
      if (scope === "page") {
        const replaced = records.filter((record) => record.page === page);
        const rowIds = replaced.map((record) => record.id);
        await RecordModel.removeOverrides(client, document.id, rowIds);
      } else {
        await RecordModel.clearOverrides(client, document.id);
      }
      if (export_columns) {
        const columns = withNewRegions(export_columns, result.pages);
        await RecordModel.saveExportColumns(client, document.id, columns);
      }
    },
  );
  return c.json({ document: detail }, 200);
};
