import type { DocumentSummary } from "../types/documentType.js";
import type {
  Course,
  CourseResult,
  CourseRow,
  MarkCell,
  Problem,
  SemesterResult,
  Slot,
  Student,
} from "../types/semesterType.js";
import { examinerAverage, gradeAverage, needsThird, round, SLOTS } from "./marks.js";

export type Marksheet = Pick<
  DocumentSummary,
  "id" | "slot" | "status" | "review_count"
> & { records: { roll: string; mark: string }[] };

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

const listed = (rolls: string[]): string =>
  rolls.length > 8
    ? `${rolls.slice(0, 8).join(", ")} and ${rolls.length - 8} more`
    : rolls.join(", ");

// Blank, a dash and absent codes count as 0. Anything else that is not a number
// has an open issue in the review, which already blocks the results.
const cellOf = (mark: string | undefined): MarkCell => {
  const text = (mark ?? "").trim();
  const value = Number(text);
  const valid = /^\d+(\.\d+)?$/.test(text);
  return { value: valid ? value : 0, text: /^[-–—]+$/.test(text) ? "" : text };
};

// A sheet lists exam rolls or class rolls. Use the one that matches more rows,
// like the extractor does when it checks them.
// Returns the exam roll for every roll the sheet may contain.
export const rollsOf = (
  records: Marksheet["records"],
  students: Student[],
): Map<string, string> => {
  const byExam = new Map(students.map((s) => [s.exam_roll, s.exam_roll]));
  const byClass = new Map(
    students.filter((s) => s.class_roll).map((s) => [s.class_roll, s.exam_roll]),
  );
  const hits = (rolls: Map<string, string>) =>
    records.filter(({ roll }) => rolls.has(roll)).length;
  return hits(byClass) > hits(byExam) ? byClass : byExam;
};

const marksByExamRoll = (
  records: Marksheet["records"],
  students: Student[],
): { marks: Map<string, string>; unknown: string[] } => {
  const rolls = rollsOf(records, students);
  const marks = new Map<string, string>();
  const unknown: string[] = [];
  for (const { roll, mark } of records) {
    const student = rolls.get(roll);
    if (student) marks.set(student, mark);
    else unknown.push(roll || "(blank)");
  }
  return { marks, unknown };
};

export const courseResult = (
  course: Pick<Course, "type">,
  students: Student[],
  sheets: Marksheet[],
): CourseResult => {
  const problems: Problem[] = [];
  const notices: string[] = [];
  const marks = new Map<Slot, Map<string, string>>();

  for (const { id, label, optional } of SLOTS[course.type]) {
    const sheet = sheets.find(({ slot }) => slot === id);
    if (!sheet) {
      if (!optional) problems.push({ message: `Upload the ${label} marksheet` });
      continue;
    }
    const document_id = sheet.id;
    if (sheet.status !== "ready") {
      const failed = sheet.status === "error" || sheet.status === "cancelled";
      problems.push({
        message: failed
          ? `The ${label} marksheet could not be read. Upload it again`
          : `The ${label} marksheet is still being read`,
        document_id,
      });
      continue;
    }
    const matched = marksByExamRoll(sheet.records, students);
    marks.set(id, matched.marks);
    if (sheet.review_count) {
      const verb = sheet.review_count === 1 ? "needs" : "need";
      problems.push({
        message: `${plural(sheet.review_count, "row")} of the ${label} marksheet ${verb} a look`,
        document_id,
      });
    } else if (matched.unknown.length) {
      problems.push({
        message: `The ${label} marksheet has rolls that are not in the student list: ${listed(matched.unknown)}`,
        document_id,
      });
    }
    if (!optional) {
      const blank = students.filter((s) => !cellOf(matched.marks.get(s.exam_roll)).text);
      if (blank.length) {
        notices.push(
          `${label}: ${plural(blank.length, "student")} without a mark, counted as 0 (${listed(blank.map((s) => s.exam_roll))})`,
        );
      }
    }
  }

  const missingThird: string[] = [];
  let unusedThird = 0;
  const rows = students.map((student): CourseRow => {
    const row: CourseRow = {
      ...student,
      marks: {},
      difference: null,
      third_needed: false,
      average: null,
      total: null,
    };
    for (const [slot, byRoll] of marks) {
      row.marks[slot] = cellOf(byRoll.get(student.exam_roll));
    }
    const { viva, tutorial, final, examiner1, examiner2, examiner3 } = row.marks;
    if (course.type === "viva" && viva) row.total = viva.value;
    if (course.type === "lab" && tutorial && final) {
      row.total = round(tutorial.value + final.value);
    }
    if (course.type === "theory" && examiner1 && examiner2) {
      row.difference = round(Math.abs(examiner1.value - examiner2.value));
      row.third_needed = needsThird(examiner1.value, examiner2.value);
      // A blank 3rd mark is not a 0: the student has to wait for it.
      const third = /^\d/.test(examiner3?.text ?? "") ? examiner3 : undefined;
      if (row.third_needed && !third) missingThird.push(student.exam_roll);
      else {
        row.average = examinerAverage(
          examiner1.value,
          examiner2.value,
          third?.value ?? 0,
        );
        if (tutorial) row.total = round(tutorial.value + row.average);
      }
      if (!row.third_needed && third) unusedThird += 1;
    }
    return row;
  });

  if (missingThird.length) {
    problems.push({
      message: `The 3rd examiner's mark is needed for ${plural(missingThird.length, "student")}: ${listed(missingThird)}`,
      document_id: sheets.find(({ slot }) => slot === "examiner3")?.id,
    });
  }
  if (unusedThird) {
    notices.push(
      `3rd Examiner: ${plural(unusedThird, "mark")} not used, because the first two examiners differ by 12 or less`,
    );
  }
  return { rows, problems, notices };
};

// Students whose 3rd mark is needed but missing.
export const waitingForThird = ({ rows }: CourseResult): number =>
  rows.filter((row) => row.third_needed && row.average === null).length;

export const semesterResult = (
  courses: Course[],
  students: Student[],
  results: CourseResult[],
): SemesterResult => ({
  courses: courses.map((course, index) => ({
    ...course,
    problems: results[index].problems,
    notices: results[index].notices,
  })),
  problems: courses.length ? [] : [{ message: "Add the courses of this semester" }],
  rows: students.map((student, position) => {
    const totals = results.map(({ rows }) => rows[position].total);
    const known = totals.filter((total) => total !== null);
    return {
      ...student,
      totals,
      cgpa:
        courses.length && known.length === courses.length
          ? gradeAverage(
              courses.map(({ credit }, index) => ({ credit, total: known[index] })),
            )
          : null,
    };
  }),
});

export const isFinal = (result: SemesterResult): boolean =>
  !result.problems.length && result.courses.every(({ problems }) => !problems.length);
