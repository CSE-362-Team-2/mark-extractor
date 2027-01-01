import type { Context } from "hono";
import { CourseModel } from "../models/courseModel.js";
import { DocumentModel } from "../models/documentModel.js";
import { SemesterModel } from "../models/semesterModel.js";
import type { Course, Semester } from "../types/semesterType.js";
import type { AuthEnv } from "../types/userType.js";
import { HttpError } from "../utils/httpError.js";
import { parseSlot, SLOTS } from "../utils/marks.js";
import { courseResult } from "../utils/results.js";
import { parseBody } from "../utils/reviewInput.js";
import { parseCourse } from "../utils/semesterInput.js";
import { marksheetTemplate, resultWorkbook } from "../utils/workbook.js";
import { removeWithFiles, sendWorkbook } from "./semesterController.js";

type CourseContext = Context<AuthEnv>;

const ownedCourse = async (
  c: CourseContext,
): Promise<{ course: Course; semester: Semester }> => {
  const userId = c.get("user").id;
  const course = await CourseModel.findOwned(c.req.param("id") ?? "", userId);
  const semester = course && (await SemesterModel.findOwned(course.semester_id, userId));
  if (!semester) throw new HttpError(404, 530, "Course not found");
  return { course, semester };
};

const load = async (course: Course) => {
  const students = await SemesterModel.getStudents(course.semester_id);
  const documents = await DocumentModel.findByCourses([course.id]);
  const marks = await DocumentModel.getMarks(documents.map(({ id }) => id));
  const sheets = documents.map((document) => ({
    ...document,
    records: marks.get(document.id) ?? [],
  }));
  return { students, documents, result: courseResult(course, students, sheets) };
};

// GET /api/courses/:id
export const getCourse = async (c: CourseContext) => {
  const { course, semester } = await ownedCourse(c);
  const { documents, result } = await load(course);
  return c.json({ course, semester, slots: SLOTS[course.type], documents, result }, 200);
};

// PATCH /api/courses/:id
export const updateCourse = async (c: CourseContext) => {
  const { course } = await ownedCourse(c);
  const input = parseCourse(await parseBody(c.req.json()));
  if (!(await CourseModel.update(course.id, input))) {
    throw new HttpError(
      409,
      526,
      "Delete the uploaded marksheets before changing the course type",
    );
  }
  return c.json({ course: (await ownedCourse(c)).course }, 200);
};

// DELETE /api/courses/:id
export const deleteCourse = async (c: CourseContext) => {
  const { course } = await ownedCourse(c);
  await removeWithFiles("courses", course.id);
  return c.body(null, 204);
};

// GET /api/courses/:id/template/:slot
export const getTemplate = async (c: CourseContext) => {
  const { course, semester } = await ownedCourse(c);
  const slot = parseSlot(course.type, c.req.param("slot"));
  const { students, result } = await load(course);
  // The 3rd examiner only gets the students who need one, once they are known.
  const third = result.rows.filter((row) => row.third_needed);
  const listed = slot.id === "examiner3" && third.length ? third : students;
  const data = await marksheetTemplate(semester, course, slot, listed);
  return sendWorkbook(c, `${course.code}-${slot.id}-template.xlsx`, data);
};

// GET /api/courses/:id/export
export const exportCourse = async (c: CourseContext) => {
  const { course, semester } = await ownedCourse(c);
  const { students, result } = await load(course);
  if (result.problems.length) {
    throw new HttpError(
      409,
      532,
      "This course is not complete yet. Resolve the open points first",
    );
  }
  const courses = [{ course, rows: result.rows }];
  const data = await resultWorkbook({ semester, students, courses, cgpa: null });
  return sendWorkbook(c, `${course.code}-results.xlsx`, data);
};
