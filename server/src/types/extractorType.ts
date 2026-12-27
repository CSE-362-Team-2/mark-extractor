import type {
  ExportColumn,
  ExportOverrides,
  Layout,
  MarkRecord,
  PageData,
  RecordStatus,
} from "./documentType.js";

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
  allow_fractions: boolean;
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

export type DiscoverPayload = {
  pages: PageData[];
  records: MarkRecord[];
  export_columns: ExportColumn[] | null;
};

export type TablePayload = {
  pages: PageData[];
  records: MarkRecord[];
  columns: ExportColumn[] | null;
  overrides: ExportOverrides;
};

export type TableRow = {
  id: string;
  page: number;
  values: Record<string, string>;
  original: Record<string, string>;
  method: string;
  status: RecordStatus;
  issues: string[];
};

export type TableResult = {
  columns: ExportColumn[];
  rows: TableRow[];
  row_count: number;
};
