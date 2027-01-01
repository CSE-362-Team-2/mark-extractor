import type { Context } from "hono";
import { CourseModel } from "../models/courseModel.js";
import { DocumentModel } from "../models/documentModel.js";
import { SemesterModel } from "../models/semesterModel.js";
import type { CourseResult, Semester, Student } from "../types/semesterType.js";
import type { AuthEnv } from "../types/userType.js";
import { extractorClient, fromExtractor } from "../utils/extractorClient.js";
import { HttpError } from "../utils/httpError.js";
import { ABSENT_CODES, SLOTS } from "../utils/marks.js";
import { courseResult, isFinal, type Marksheet, semesterResult } from "../utils/results.js";
import { parseBody } from "../utils/reviewInput.js";
import { parseCourse, parseSemester } from "../utils/semesterInput.js";
import { storage } from "../utils/storage.js";
import { readUpload } from "../utils/uploadFile.js";
import { resultWorkbook, studentTemplate } from "../utils/workbook.js";

type SemesterContext = Context<AuthEnv>;

const ownedSemester = async (c: SemesterContext): Promise<Semester> => {
  const id = c.req.param("id") ?? "";
  const semester = await SemesterModel.findOwned(id, c.get("user").id);
  if (!semester) throw new HttpError(404, 500, "Semester not found");
  return semester;
};

export const sendWorkbook = (c: Context, filename: string, data: ArrayBuffer) =>
  c.body(data, 200, {
    "Cache-Control": "private, no-store",
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
  });

const readStudents = async (file: unknown): Promise<Student[]> => {
  const { data, filename } = await readUpload(file, [".xlsx", ".csv"]);
  return (await fromExtractor(extractorClient.readStudents(data, filename))).students;
};

// GET /api/semesters
export const getSemesters = async (c: SemesterContext) => {
  const semesters = await SemesterModel.findAll(c.get("user").id);
  return c.json({ semesters }, 200);
};

// GET /api/semesters/template
export const getStudentTemplate = async (c: SemesterContext) =>
  sendWorkbook(c, "students-template.xlsx", await studentTemplate());

// POST /api/semesters
export const createSemester = async (c: SemesterContext) => {
  const body = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
  const input = parseSemester(body);
  const students = await readStudents(body.file);
  const semester = await SemesterModel.create(c.get("user").id, input, students);
  return c.json({ semester }, 201);
};

// GET /api/semesters/:id
export const getSemester = async (c: SemesterContext) => {
  const semester = await ownedSemester(c);
  const [students, courses] = await Promise.all([
    SemesterModel.getStudents(semester.id),
    CourseModel.findBySemester(semester.id),
  ]);
  const documents = await DocumentModel.findByCourses(courses.map(({ id }) => id));
  return c.json(
    {
      semester,
      students,
      courses: courses.map((course) => ({
        ...course,
        slots: SLOTS[course.type],
        documents: documents.filter(({ course_id }) => course_id === course.id),
      })),
    },
    200,
  );
};

// PATCH /api/semesters/:id
export const updateSemester = async (c: SemesterContext) => {
  const { id } = await ownedSemester(c);
  const input = parseSemester(await parseBody(c.req.json()));
  await SemesterModel.update(id, input);
  return c.json({ semester: await ownedSemester(c) }, 200);
};

// PUT /api/semesters/:id/students
export const replaceStudents = async (c: SemesterContext) => {
  const { id } = await ownedSemester(c);
  const body = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
  const students = await readStudents(body.file);

  // The list decides which rolls are valid, so every marksheet is checked again.
  const courses = await CourseModel.findBySemester(id);
  const summaries = await DocumentModel.findByCourses(courses.map((course) => course.id));
  if (summaries.some(({ status }) => !["ready", "error", "cancelled"].includes(status))) {
    throw new HttpError(409, 511, "Wait until every marksheet has been read");
  }
  const rosters = [
    students.map((student) => student.exam_roll),
    students.map((student) => student.class_roll).filter(Boolean),
  ];
  const documents = [];
  for (const summary of summaries.filter(({ status }) => status === "ready")) {
    const document = await DocumentModel.findOwned(summary.id, c.get("user").id);
    if (!document) continue;
    const records = await fromExtractor(
      extractorClient.validate({
        records: await DocumentModel.getRecords(document.id),
        max_mark: document.max_mark,
        absent_codes: ABSENT_CODES,
        rosters,
      }),
    );
    documents.push({ id: document.id, version: document.version, records });
  }
  await SemesterModel.replaceStudents(id, students, documents);
  return c.json({ students }, 200);
};

// DELETE /api/semesters/:id
export const deleteSemester = async (c: SemesterContext) => {
  const { id } = await ownedSemester(c);
  await removeWithFiles("semesters", id);
  return c.body(null, 204);
};

export const removeWithFiles = async (table: "semesters" | "courses", id: string) => {
  const documents = await SemesterModel.remove(table, id);
  if (!documents) {
    throw new HttpError(
      409,
      311,
      "A marksheet is still being read. Cancel it or wait before deleting",
    );
  }
  for (const document of documents) await storage.deleteDocument(document);
};

// POST /api/semesters/:id/courses
export const createCourse = async (c: SemesterContext) => {
  const { id } = await ownedSemester(c);
  const input = parseCourse(await parseBody(c.req.json()));
  return c.json({ course: await CourseModel.create(id, input) }, 201);
};

const loadResults = async (semester: Semester) => {
  const [students, courses] = await Promise.all([
    SemesterModel.getStudents(semester.id),
    CourseModel.findBySemester(semester.id),
  ]);
  const documents = await DocumentModel.findByCourses(courses.map(({ id }) => id));
  const marks = await DocumentModel.getMarks(documents.map(({ id }) => id));
  const sheets: (Marksheet & { course_id: string })[] = documents.map((document) => ({
    ...document,
    records: marks.get(document.id) ?? [],
  }));
  const results: CourseResult[] = courses.map((course) =>
    courseResult(
      course,
      students,
      sheets.filter(({ course_id }) => course_id === course.id),
    ),
  );
  return { students, courses, results, summary: semesterResult(courses, students, results) };
};

// GET /api/semesters/:id/results
export const getResults = async (c: SemesterContext) => {
  const semester = await ownedSemester(c);
  const { summary } = await loadResults(semester);
  return c.json({ semester, ...summary, final: isFinal(summary) }, 200);
};

// GET /api/semesters/:id/export
export const exportResults = async (c: SemesterContext) => {
  const semester = await ownedSemester(c);
  const { students, courses, results, summary } = await loadResults(semester);
  if (!isFinal(summary)) {
    throw new HttpError(
      409,
      513,
      "The results are not complete yet. Resolve the open points first",
    );
  }
  const data = await resultWorkbook({
    semester,
    students,
    courses: courses.map((course, index) => ({ course, rows: results[index].rows })),
    cgpa: summary.rows.map((row) => row.cgpa),
  });
  const { batch, year_of_study, semester_number, exam_year } = semester;
  const name = `results-${year_of_study}-${semester_number}-${exam_year}-batch-${batch}.xlsx`;
  return sendWorkbook(c, name.replace(/[^\p{L}\p{N}._-]+/gu, "-"), data);
};
