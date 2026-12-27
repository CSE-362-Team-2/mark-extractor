export type DocumentStatus =
  | "queued"
  | "processing"
  | "cancelling"
  | "cancelled"
  | "ready"
  | "error";

// Fractions of the page, from 0 to 1: [left, top, right, bottom]
export type Box = [number, number, number, number];

export type Word = { text: string; box: Box; confidence: number };

export type Layout = {
  roll: [number, number];
  mark: [number, number];
  top: number;
  bottom: number;
  label: string;
  max_mark: number | null;
  automatic: boolean;
};

export type MarkCandidate = {
  id: string;
  label: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  max_mark: number | null;
  score: number;
};

// What the extractor needs to know about a page, besides its image.
export type PageData = {
  number: number;
  method: string;
  words: Word[];
  layout: Layout | null;
  mark_candidates: MarkCandidate[];
  notes: string[];
};

export type DocumentPage = Omit<PageData, "words"> & {
  width: number;
  height: number;
};

// One student row, in the extractor's shape.
export type MarkRecord = {
  id: string;
  page: number;
  roll: string;
  mark: string;
  raw_roll: string;
  raw_mark: string;
  box: Box;
  method: string;
  confidence: number;
  max_mark: number | null;
  reviewed: boolean;
  issues: string[];
};

export type RecordStatus = "Needs review" | "Reviewed" | "Ready";

export type RecordView = MarkRecord & { status: RecordStatus };

export type ExportColumn = {
  id: string;
  name: string;
  kind: "text" | "number";
  source: "roll" | "mark" | "region";
  regions: Record<string, Box>;
};

// { [row id]: { [column id]: corrected value } }
export type ExportOverrides = Record<string, Record<string, string>>;

// A row of the documents table.
export type DocumentRow = {
  id: string;
  user_id: number;
  filename: string;
  mime_type: string;
  status: DocumentStatus;
  progress: string;
  error: string | null;
  force_ocr: boolean;
  version: number;
  max_mark: number | null;
  absent_codes: string[];
  allow_fractions: boolean;
  warnings: string[];
  export_columns: ExportColumn[] | null;
  export_overrides: ExportOverrides;
  created_at: Date;
  updated_at: Date;
};

export type DocumentSummary = Pick<
  DocumentRow,
  | "id"
  | "filename"
  | "status"
  | "progress"
  | "error"
  | "version"
  | "created_at"
  | "updated_at"
> & { page_count: number; row_count: number; review_count: number };

export type DocumentDetail = DocumentSummary &
  Pick<
    DocumentRow,
    | "max_mark"
    | "absent_codes"
    | "allow_fractions"
    | "warnings"
    | "export_columns"
  > & {
    verified_count: number;
    pages: DocumentPage[];
    records: RecordView[];
  };
