import type {
  CourseType,
  SlotInfo,
} from "../types/semesterType.js";
import { HttpError } from "./httpError.js";

// The marksheets of each course type, in upload order.
export const SLOTS: Record<CourseType, SlotInfo[]> = {
  viva: [{ id: "viva", label: "Viva", max_mark: 100 }],
  theory: [
    { id: "tutorial", label: "Tutorial", max_mark: 40 },
    { id: "examiner1", label: "1st Examiner", max_mark: 60 },
    { id: "examiner2", label: "2nd Examiner", max_mark: 60 },
    { id: "examiner3", label: "3rd Examiner", max_mark: 60, optional: true },
  ],
  lab: [
    { id: "tutorial", label: "Tutorial", max_mark: 60 },
    { id: "final", label: "Final", max_mark: 40 },
  ],
};

export const parseSlot = (type: CourseType, slot: string | undefined): SlotInfo => {
  const found = SLOTS[type].find(({ id }) => id === slot);
  if (!found) {
    throw new HttpError(404, 531, "This course type has no such marksheet");
  }
  return found;
};

// Accepted in place of a mark. They count as 0.
export const ABSENT_CODES = ["AB", "ABS", "Absent", "A"];

// More than 20% of the 60 marks: the 3rd examiner decides.
export const MAX_DIFFERENCE = 12;

// Marks have a few decimals at most. Rounding removes floating-point noise such
// as 12.000000000000002, which would otherwise call for a 3rd examiner.
export const round = (value: number, digits = 4): number => {
  const scale = 10 ** digits;
  return Math.round((value + Number.EPSILON) * scale) / scale;
};

export const needsThird = (first: number, second: number): boolean =>
  round(Math.abs(first - second)) > MAX_DIFFERENCE;

// The 3rd mark together with the closer of the other two. When both are equally
// close, the greater one counts.
export const examinerAverage = (
  first: number,
  second: number,
  third: number,
): number => {
  if (!needsThird(first, second)) return round((first + second) / 2);
  const toFirst = round(Math.abs(first - third));
  const toSecond = round(Math.abs(second - third));
  let closest = Math.max(first, second);
  if (toFirst < toSecond) closest = first;
  if (toFirst > toSecond) closest = second;
  return round((third + closest) / 2);
};

// From this total on, the grade point.
export const GRADES: [from: number, point: number][] = [
  [0, 0],
  [40, 2],
  [45, 2.25],
  [50, 2.5],
  [55, 2.75],
  [60, 3],
  [65, 3.25],
  [70, 3.5],
  [75, 3.75],
  [80, 4],
];

export const gradePoint = (total: number): number =>
  GRADES.findLast(([from]) => total >= from)?.[1] ?? 0;

export const gradeAverage = (courses: { total: number; credit: number }[]): number => {
  const credits = courses.reduce((sum, { credit }) => sum + credit, 0);
  const points = courses.reduce(
    (sum, { total, credit }) => sum + gradePoint(total) * credit,
    0,
  );
  return credits ? round(round(points / credits, 8), 2) : 0;
};

const ORDINALS = ["", "1st", "2nd", "3rd", "4th"];
export const ordinal = (value: number): string => ORDINALS[value] ?? `${value}th`;

