import type {
  Layout,
  MarkRecord,
  PageData,
} from "./documentType.js";
import type { Student } from "./semesterType.js";

// Lines of the NDJSON stream returned by POST /extract
export type ExtractEvent =
  | { type: "progress"; message: string }
  | ({
      type: "page";
      width: number;
      height: number;
      image_png_base64: string;
    } & PageData)
  | { type: "result"; records: MarkRecord[]; warnings: string[] }
  | { type: "error"; message: string };

export type PageImage = { number: number; data: Uint8Array };

export type ValidationSettings = {
  max_mark: number | null;
  absent_codes: string[];
  // The exam rolls and the class rolls of the semester.
  rosters: string[][];
};

export type ReextractPayload = ValidationSettings & {
  pages: PageData[];
  records: MarkRecord[];
  warnings: string[];
  page: number;
  scope: "page" | "all" | "auto";
  layout: Layout | null;
};

export type ReextractResult = {
  pages: PageData[];
  records: MarkRecord[];
  warnings: string[];
};

export type ValidatePayload = ValidationSettings & { records: MarkRecord[] };

export type StudentList = { students: Student[]; warnings: string[] };
