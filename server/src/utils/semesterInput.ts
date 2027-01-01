import type { CourseInput, CourseType, SemesterInput } from "../types/semesterType.js";
import { HttpError } from "./httpError.js";
import { SLOTS } from "./marks.js";
import { type Body, isText } from "./reviewInput.js";

const integer = (value: unknown, from: number, to: number): number | null => {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return Number.isInteger(number) && (number as number) >= from && (number as number) <= to
    ? (number as number)
    : null;
};

const text = (value: unknown, maxLength: number): string | null => {
  const trimmed = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : null;
  return trimmed && isText(trimmed, maxLength) ? trimmed : null;
};

// Numbers may be strings, because the first request is a form with a file.
export const parseSemester = (body: Body): SemesterInput => {
  const batch = text(body.batch, 20);
  if (!batch) throw new HttpError(400, 501, "Enter a batch of up to 20 characters");
  const year_of_study = integer(body.year_of_study, 1, 4);
  if (!year_of_study) throw new HttpError(400, 502, "The year must be from 1 to 4");
  const semester_number = integer(body.semester_number, 1, 2);
  if (!semester_number) throw new HttpError(400, 503, "The semester must be 1 or 2");
  const exam_year = integer(body.exam_year, 2000, 2100);
  if (!exam_year) throw new HttpError(400, 504, "Enter an exam year such as 2025");
  return { batch, year_of_study, semester_number, exam_year };
};

export const parseCourse = (body: Body): CourseInput => {
  // "cse 303" and "CSE303" are the same course as "CSE-303".
  const match = /^([A-Z]{2,8})[\s-]*(\d{2,5}[A-Z]?)$/.exec(
    String(body.code ?? "").trim().toUpperCase(),
  );
  if (!match) throw new HttpError(400, 521, "Enter a course code such as CSE-303");
  const name = text(body.name, 120);
  if (!name) throw new HttpError(400, 522, "Enter a course name of up to 120 characters");
  if (typeof body.type !== "string" || !Object.hasOwn(SLOTS, body.type)) {
    throw new HttpError(400, 523, "The course type must be theory, lab or viva");
  }
  const credit = Number(body.credit);
  if (!(credit > 0 && credit <= 20 && Number.isInteger(credit * 4))) {
    throw new HttpError(400, 524, "Enter the credit of the course, such as 3 or 1.5");
  }
  return {
    code: `${match[1]}-${match[2]}`,
    name,
    type: body.type as CourseType,
    credit,
  };
};
