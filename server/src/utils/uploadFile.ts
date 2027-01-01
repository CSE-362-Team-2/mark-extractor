import path from "node:path";
import { HttpError } from "./httpError.js";

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
export const TOO_LARGE = {
  errCode: 306,
  errMsg: "The file exceeds the 50 MB limit",
};

type FileType = {
  mime_type: string;
  matches: (data: Buffer) => boolean;
};

const startsWith =
  (...signatures: string[]) =>
  (data: Buffer): boolean =>
    signatures.some((signature) => {
      const bytes = Buffer.from(signature, "latin1");
      return data.subarray(0, bytes.length).equals(bytes);
    });

const jpeg: FileType = {
  mime_type: "image/jpeg",
  matches: startsWith("\xff\xd8\xff"),
};
const tiff: FileType = {
  mime_type: "image/tiff",
  matches: startsWith("II*\0", "MM\0*"),
};

const FILE_TYPES: Record<string, FileType> = {
  ".pdf": {
    mime_type: "application/pdf",
    // Readers accept a header anywhere in the first 1024 bytes.
    matches: (data) => data.subarray(0, 1024).includes("%PDF-"),
  },
  // An .xlsx file is a ZIP archive.
  ".xlsx": {
    mime_type:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    matches: startsWith("PK\x03\x04"),
  },
  ".csv": {
    mime_type: "text/csv",
    matches: (data) => !data.includes(0),
  },
  ".png": {
    mime_type: "image/png",
    matches: startsWith("\x89PNG\r\n\x1a\n"),
  },
  ".jpg": jpeg,
  ".jpeg": jpeg,
  ".tif": tiff,
  ".tiff": tiff,
  ".bmp": { mime_type: "image/bmp", matches: startsWith("BM") },
  ".webp": {
    mime_type: "image/webp",
    matches: (data) =>
      startsWith("RIFF")(data) &&
      data.subarray(8, 12).toString("latin1") === "WEBP",
  },
};

// Throws HttpError when the file cannot be used.
export const readUpload = async (
  file: unknown,
  extensions = Object.keys(FILE_TYPES),
): Promise<{ filename: string; mime_type: string; data: Buffer }> => {
  if (!(file instanceof File)) {
    throw new HttpError(400, 303, "Choose a file to upload");
  }
  const filename = sanitizeFilename(file.name);
  const type = FILE_TYPES[path.extname(filename).toLowerCase()];
  if (!type || !extensions.includes(path.extname(filename).toLowerCase())) {
    throw new HttpError(
      415,
      304,
      `Choose one of these file types: ${extensions.join(", ")}`,
    );
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new HttpError(413, TOO_LARGE.errCode, TOO_LARGE.errMsg);
  }
  if (file.size === 0) throw new HttpError(400, 305, "The file is empty");
  const data = Buffer.from(await file.arrayBuffer());
  if (!type.matches(data)) {
    throw new HttpError(
      415,
      307,
      "The content of this file does not match its extension",
    );
  }
  return { filename, mime_type: type.mime_type, data };
};

// Keeps letters of every script, so names stay readable.
export const sanitizeFilename = (filename: string): string => {
  const base = filename.normalize("NFC").split(/[\\/]/).at(-1) ?? "";
  const extension = path.extname(base);
  const stem = [...path.basename(base, extension)]
    .slice(0, 100)
    .join("")
    .replace(/[^\p{L}\p{M}\p{N}_ .()-]/gu, "_")
    .replace(/^[. ]+|[. ]+$/g, "");
  return (stem || "marksheet") + extension.toLowerCase();
};
