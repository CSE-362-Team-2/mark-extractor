import type { DocumentSummary } from "./documentType.js";

export type CourseType = "theory" | "lab" | "viva";

// Which marksheet of a course a document is.
export type Slot =
  | "viva"
  | "tutorial"
  | "final"
  | "examiner1"
  | "examiner2"
  | "examiner3";

export type SlotInfo = {
  id: Slot;
  label: string;
  max_mark: number;
  // The 3rd examiner is only needed for some students.
  optional?: boolean;
};

export type Semester = {
  id: string;
  user_id: number;
  batch: string;
  year_of_study: number;
  semester_number: number;
  exam_year: number;
  created_at: Date;
  updated_at: Date;
};

export type SemesterInput = Pick<
  Semester,
  "batch" | "year_of_study" | "semester_number" | "exam_year"
>;

export type Student = { class_roll: string; exam_roll: string; name: string };

export type Course = {
  id: string;
  semester_id: string;
  code: string;
  name: string;
  type: CourseType;
  credit: number;
  created_at: Date;
  updated_at: Date;
};

export type CourseInput = Pick<Course, "code" | "name" | "type" | "credit">;

export type CourseWithDocuments = Course & { documents: DocumentSummary[] };

// `text` is what the marksheet says: a number, an absent code, or "" when blank.
export type MarkCell = { value: number; text: string };

export type CourseRow = Student & {
  marks: Partial<Record<Slot, MarkCell>>;
  difference: number | null;
  third_needed: boolean;
  average: number | null;
  // Null until every marksheet that this student needs is there.
  total: number | null;
};

// A reason why results are not final. The link opens the marksheet to fix.
export type Problem = { message: string; document_id?: string };

export type CourseResult = {
  rows: CourseRow[];
  problems: Problem[];
  // Worth knowing, but not in the way: blank marks that count as 0, for example.
  notices: string[];
};

export type SemesterResult = {
  courses: (Course & { problems: Problem[]; notices: string[] })[];
  rows: (Student & { totals: (number | null)[]; cgpa: number | null })[];
  problems: Problem[];
};
