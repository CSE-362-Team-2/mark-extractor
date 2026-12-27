import { randomUUID } from "node:crypto";
import type { Context } from "hono";
import { DocumentModel } from "../models/documentModel.js";
import type { DocumentDetail, DocumentRow } from "../types/documentType.js";
import type { AuthEnv } from "../types/userType.js";
import { extractionQueue } from "../utils/extractionQueue.js";
import { HttpError } from "../utils/httpError.js";
import { storage } from "../utils/storage.js";
import {
  fileTypeOf,
  MAX_UPLOAD_BYTES,
  sanitizeFilename,
  TOO_LARGE,
} from "../utils/uploadFile.js";

type DocumentContext = Context<AuthEnv>;

const notFound = () => new HttpError(404, 300, "Document not found");

const documentId = (c: DocumentContext): string => c.req.param("id") ?? "";

const ownedDocument = async (c: DocumentContext): Promise<DocumentRow> => {
  const userId = c.get("user").id;
  const document = await DocumentModel.findOwned(documentId(c), userId);
  if (!document) throw notFound();
  return document;
};

const detail = async (c: DocumentContext, id: string): Promise<DocumentDetail> => {
  const document = await DocumentModel.getDetail(id, c.get("user").id);
  if (!document) throw notFound();
  return document;
};

const sendFile = async (
  c: DocumentContext,
  file: Promise<Buffer>,
  headers: Record<string, string>,
) => {
  let data: Buffer;
  try {
    data = await file;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    throw new HttpError(404, 313, "The stored file is missing");
  }
  return c.body(new Uint8Array(data), 200, {
    ...headers,
    "Cache-Control": "private, max-age=3600",
  });
};

// GET /api/documents
export const getDocuments = async (c: DocumentContext) => {
  const documents = await DocumentModel.findSummaries(c.get("user").id);
  return c.json({ documents, count: documents.length }, 200);
};

// POST /api/documents
export const uploadDocument = async (c: DocumentContext) => {
  const body = await c.req.parseBody().catch(() => null);
  const file = body?.file;
  if (!body || !(file instanceof File)) {
    return c.json({ errCode: 303, errMsg: "Choose a file to upload" }, 400);
  }

  const filename = sanitizeFilename(file.name);
  const type = fileTypeOf(filename);
  if (!type) {
    return c.json(
      {
        errCode: 304,
        errMsg: "Choose a PDF, PNG, JPEG, TIFF, BMP, or WebP file",
      },
      415,
    );
  }
  if (file.size > MAX_UPLOAD_BYTES) return c.json(TOO_LARGE, 413);
  if (file.size === 0) {
    return c.json(
      {
        errCode: 305,
        errMsg: "The file is empty. Choose a PDF or image with a marksheet",
      },
      400,
    );
  }
  const data = Buffer.from(await file.arrayBuffer());
  if (!type.matches(data)) {
    return c.json(
      {
        errCode: 307,
        errMsg: "The content of this file does not match its extension",
      },
      415,
    );
  }

  const id = randomUUID();
  try {
    await storage.saveSource(id, filename, data);
    await DocumentModel.create({
      id,
      user_id: c.get("user").id,
      filename,
      mime_type: type.mime_type,
      force_ocr: body.force_ocr === "true",
    });
  } catch (error) {
    await storage.deleteDocument(id);
    throw error;
  }
  const document = await detail(c, id);
  extractionQueue.add(id, typeof body.password === "string" ? body.password : "");
  return c.json({ document }, 202);
};

// GET /api/documents/:id
export const getDocument = async (c: DocumentContext) => {
  return c.json({ document: await detail(c, documentId(c)) }, 200);
};

// DELETE /api/documents/:id
export const deleteDocument = async (c: DocumentContext) => {
  const { id } = await ownedDocument(c);
  if (!(await DocumentModel.remove(id))) {
    return c.json(
      {
        errCode: 311,
        errMsg:
          "Cancel extraction and wait for it to stop before deleting this document",
      },
      409,
    );
  }
  await storage.deleteDocument(id);
  return c.body(null, 204);
};

// POST /api/documents/:id/cancel
export const cancelDocument = async (c: DocumentContext) => {
  const { id } = await ownedDocument(c);
  if (!(await DocumentModel.requestCancel(id))) {
    return c.json(
      { errCode: 310, errMsg: "This extraction is no longer running" },
      409,
    );
  }
  extractionQueue.cancel(id);
  return c.json({ document: await detail(c, id) }, 200);
};

// GET /api/documents/:id/source
export const getSource = async (c: DocumentContext) => {
  const { id, filename, mime_type } = await ownedDocument(c);
  return sendFile(c, storage.readSource(id, filename), {
    "Content-Type": mime_type,
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
  });
};

// GET /api/documents/:id/pages/:number
export const getPageImage = async (c: DocumentContext) => {
  const { id } = await ownedDocument(c);
  const number = Number(c.req.param("number"));
  if (!(await DocumentModel.hasPage(id, number))) {
    return c.json({ errCode: 312, errMsg: "Page not found" }, 404);
  }
  return sendFile(c, storage.readPage(id, number), {
    "Content-Type": "image/png",
  });
};
