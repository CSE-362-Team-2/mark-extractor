import { randomUUID } from "node:crypto";
import type { Context } from "hono";
import { CourseModel } from "../models/courseModel.js";
import { assertEditable, DocumentModel } from "../models/documentModel.js";
import { RecordModel } from "../models/recordModel.js";
import { SemesterModel } from "../models/semesterModel.js";
import type { DocumentRow, MarkRecord } from "../types/documentType.js";
import type { PageImage, ValidationSettings } from "../types/extractorType.js";
import type { RowValues } from "../types/reviewType.js";
import type { AuthEnv } from "../types/userType.js";
import { extractorClient, fromExtractor } from "../utils/extractorClient.js";
import { HttpError } from "../utils/httpError.js";
import { ABSENT_CODES } from "../utils/marks.js";
import { rollsOf } from "../utils/results.js";
import {
  parseBody,
  parseLayout,
  parsePage,
  parseRow,
  parseScope,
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

const settingsOf = async (document: DocumentRow): Promise<ValidationSettings> => ({
  max_mark: document.max_mark,
  absent_codes: ABSENT_CODES,
  rosters: await CourseModel.getRosters(document.course_id),
});

const validated = async (
  records: MarkRecord[],
  document: DocumentRow,
): Promise<MarkRecord[]> =>
  fromExtractor(
    extractorClient.validate({ records, ...(await settingsOf(document)) }),
  );

// A row that was typed in, not read from the page.
const manualRow = async (
  documentId: string,
  number: number,
  values: RowValues,
): Promise<MarkRecord> => {
  const page = await RecordModel.findPage(documentId, number);
  if (!page) throw pageNotFound();
  return {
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
  };
};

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

  const row = await manualRow(document.id, number, values);
  const records = [...(await DocumentModel.getRecords(document.id)), row];

  const saved = await validated(records, document);
  const detail = await DocumentModel.mutate(
    document.id,
    document.user_id,
    version,
    (client) => RecordModel.replaceAll(client, document.id, saved),
  );
  return c.json({ document: detail }, 201);
};

// PUT /api/documents/:id/marks/:examRoll
// Sets the mark of one student from the course page, where the source is not
// visible. So an invalid mark is refused here, not saved for a later review.
export const setMark = async (c: ReviewContext) => {
  const body = await parseBody(c.req.json());
  const version = parseVersion(body);
  const { mark } = parseRow({ roll: "", mark: body.mark });
  const document = await editableDocument(c, version);

  const course = await CourseModel.findOwned(document.course_id, document.user_id);
  const students = course ? await SemesterModel.getStudents(course.semester_id) : [];
  const examRoll = c.req.param("examRoll") ?? "";
  const records = await DocumentModel.getRecords(document.id);
  // The sheet may use class rolls, so a new row must use them too.
  const rolls = rollsOf(records, students);
  const roll = [...rolls].find(([, exam]) => exam === examRoll)?.[0];
  if (!roll) throw new HttpError(404, 357, "This student cannot be matched to this marksheet");

  // When a roll occurs twice, the results show the last one.
  let row = records.findLast((record) => record.roll === roll);
  if (row) {
    Object.assign(row, { mark, reviewed: true });
  } else {
    row = await manualRow(document.id, 1, { roll, mark, reviewed: true });
    records.push(row);
  }

  const saved = await validated(records, document);
  const issues = saved.find(({ id }) => id === row.id)?.issues ?? [];
  if (issues.length) throw new HttpError(422, 358, `Not saved: ${issues.join("; ")}`);
  const detail = await DocumentModel.mutate(
    document.id,
    document.user_id,
    version,
    (client) => RecordModel.replaceAll(client, document.id, saved),
  );
  return c.json({ document: detail }, 200);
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
    (client) => RecordModel.replaceAll(client, document.id, saved),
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

  const result = await fromExtractor(
    extractorClient.reextract(
      {
        pages,
        records,
        warnings: document.warnings,
        page,
        scope,
        layout,
        ...(await settingsOf(document)),
      },
      images,
    ),
  );

  const detail = await DocumentModel.mutate(
    document.id,
    document.user_id,
    version,
    async (client) => {
      await RecordModel.updatePages(client, document.id, result.pages);
      await RecordModel.replaceAll(client, document.id, result.records);
      await RecordModel.saveWarnings(client, document.id, result.warnings);
    },
  );
  return c.json({ document: detail }, 200);
};
