import path from "node:path";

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

export const fileTypeOf = (filename: string): FileType | null =>
  FILE_TYPES[path.extname(filename).toLowerCase()] ?? null;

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
