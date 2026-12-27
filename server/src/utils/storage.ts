import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "../config/env.js";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// The only place that builds paths, so nothing can escape UPLOAD_DIR.
const documentDir = (documentId: string): string => {
  if (!UUID.test(documentId)) throw new Error("Invalid document id");
  return path.join(env.uploadDir, documentId);
};

const sourcePath = (documentId: string, filename: string): string =>
  path.join(
    documentDir(documentId),
    `source${path.extname(filename).toLowerCase()}`,
  );

const pagePath = (documentId: string, page: number): string => {
  if (!Number.isInteger(page) || page < 1) throw new Error("Invalid page");
  return path.join(documentDir(documentId), "pages", `${page}.png`);
};

const save = async (file: string, data: Uint8Array): Promise<void> => {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
};

export const storage = {
  saveSource: (documentId: string, filename: string, data: Uint8Array) =>
    save(sourcePath(documentId, filename), data),

  readSource: (documentId: string, filename: string) =>
    readFile(sourcePath(documentId, filename)),

  savePage: (documentId: string, page: number, data: Uint8Array) =>
    save(pagePath(documentId, page), data),

  readPage: (documentId: string, page: number) =>
    readFile(pagePath(documentId, page)),

  deleteDocument: (documentId: string) =>
    rm(documentDir(documentId), { recursive: true, force: true }),
};
