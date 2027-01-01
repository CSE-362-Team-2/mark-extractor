import assert from "node:assert/strict";
import { test } from "node:test";
import type { Course, Slot, Student } from "../../src/types/semesterType.js";
import { examinerAverage, gradeAverage, gradePoint, needsThird } from "../../src/utils/marks.js";
import {
  courseResult,
  isFinal,
  type Marksheet,
  rollsOf,
  semesterResult,
  waitingForThird,
} from "../../src/utils/results.js";

const students: Student[] = ["1", "2", "3"].map((n) => ({
  exam_roll: `100${n}`,
  class_roll: `5${n}`,
  name: `Student ${n}`,
}));

const sheet = (slot: Slot, marks: string[], changes: Partial<Marksheet> = {}): Marksheet => ({
  id: slot,
  slot,
  status: "ready",
  review_count: 0,
  records: marks.map((mark, index) => ({ roll: `100${index + 1}`, mark })),
  ...changes,
});

const course = (type: Course["type"], credit = 3): Course => ({
  id: type,
  semester_id: "s",
  code: "CSE-301",
  name: "Course",
  type,
  credit,
  created_at: new Date(),
  updated_at: new Date(),
});

test("the 3rd examiner is needed above a difference of 12, not at 12", () => {
  assert.equal(needsThird(42, 30), false);
  assert.equal(needsThird(42.25, 30), true);
  // 45.1 - 33.1 is 12.000000000000002 in floating point.
  assert.equal(needsThird(45.1, 33.1), false);
});

test("average of the examiners", () => {
  assert.equal(examinerAverage(40, 35, 0), 37.5);
  assert.equal(examinerAverage(40, 35, 60), 37.5, "an unneeded 3rd mark is ignored");
  assert.equal(examinerAverage(50, 30, 45), 47.5, "closer to the 1st");
  assert.equal(examinerAverage(50, 30, 32), 31, "closer to the 2nd");
  assert.equal(examinerAverage(50, 30, 40), 45, "equally close: the greater one");
  assert.equal(examinerAverage(30, 50, 40), 45, "in either order");
});

test("grade points change exactly at the limits", () => {
  const totals = [0, 39.99, 40, 44.99, 45, 79.99, 80, 100];
  assert.deepEqual(totals.map(gradePoint), [0, 0, 2, 2, 2.25, 3.75, 4, 4]);
});

test("the CGPA is weighted by credit and rounded to two places", () => {
  const credits = [1, 3, 3, 1, 3, 3, 3, 1, 2, 2];
  const average = (total: number) =>
    gradeAverage(credits.map((credit) => ({ credit, total })));
  assert.equal(average(80), 4);
  assert.equal(
    gradeAverage([{ total: 80, credit: 3 }, { total: 40, credit: 1 }]),
    3.5,
  );
  // 2.125 rounds up, as in Excel.
  assert.equal(
    gradeAverage([{ total: 40, credit: 1 }, { total: 45, credit: 1 }]),
    2.13,
  );
});

test("theory: totals, and a missing 3rd mark blocks only that student", () => {
  const sheets = [
    sheet("tutorial", ["30", "35", ""]),
    sheet("examiner1", ["40", "50", "AB"]),
    sheet("examiner2", ["36", "30", ""]),
  ];
  const open = courseResult(course("theory"), students, sheets);
  assert.deepEqual(open.rows.map((row) => row.total), [68, null, 0]);
  assert.equal(open.problems.length, 1);
  assert.match(open.problems[0].message, /3rd examiner.*1002$/);

  const third = sheet("examiner3", ["60"], { records: [{ roll: "1002", mark: "48" }] });
  const done = courseResult(course("theory"), students, [...sheets, third]);
  assert.deepEqual(done.rows.map((row) => row.total), [68, 84, 0]);
  assert.deepEqual(done.problems, []);
  // Blank marks count as 0, but never silently.
  assert.match(done.notices.join("\n"), /Tutorial: 1 student .*1003/);
  assert.match(done.notices.join("\n"), /2nd Examiner: 1 student .*1003/);
});

test("a blank 3rd mark is not a 0", () => {
  const sheets = [
    sheet("tutorial", ["30", "30", "30"]),
    sheet("examiner1", ["50", "40", "40"]),
    sheet("examiner2", ["30", "40", "40"]),
    sheet("examiner3", ["", "", ""]),
  ];
  const result = courseResult(course("theory"), students, sheets);
  assert.equal(result.rows[0].total, null);
  assert.equal(result.problems[0].document_id, "examiner3");
});

test("marksheets may use class rolls, in any order", () => {
  const records = [
    { roll: "53", mark: "70" },
    { roll: "51", mark: "90" },
    { roll: "52", mark: "80.5" },
  ];
  const result = courseResult(course("viva"), students, [sheet("viva", [], { records })]);
  assert.deepEqual(result.rows.map((row) => row.total), [90, 80.5, 70]);
});

test("open points block a course", () => {
  const messages = (...sheets: Marksheet[]) =>
    courseResult(course("lab"), students, sheets).problems.map(({ message }) => message);
  const final = sheet("final", ["20", "30", "40"]);
  assert.deepEqual(messages(final), ["Upload the Tutorial marksheet"]);
  assert.match(messages(sheet("tutorial", [], { status: "processing" }), final)[0], /being read/);
  assert.match(messages(sheet("tutorial", [], { status: "error" }), final)[0], /Upload it again/);
  assert.match(messages(sheet("tutorial", ["1"], { review_count: 2 }), final)[0], /2 rows/);
  const stranger = sheet("tutorial", ["50", "50", "50", "50"]);
  assert.match(messages(stranger, final)[0], /not in the student list: 1004/);
});

test("the semester is final only when every course is", () => {
  const viva = courseResult(course("viva"), students, [sheet("viva", ["80", "60", "0"])]);
  const lab = courseResult(course("lab"), students, [
    sheet("tutorial", ["50", "30", "20"]),
    sheet("final", ["30", "20", "19.5"]),
  ]);
  const courses = [course("viva", 1), course("lab", 3)];
  const result = semesterResult(courses, students, [viva, lab]);
  assert.equal(isFinal(result), true);
  assert.deepEqual(result.rows.map((row) => row.cgpa), [4, 2.63, 0]);

  const open = courseResult(course("lab"), students, []);
  const partial = semesterResult(courses, students, [viva, open]);
  assert.equal(isFinal(partial), false);
  assert.deepEqual(partial.rows.map((row) => row.cgpa), [null, null, null]);
  assert.equal(isFinal(semesterResult([], students, [])), false);
});

test("a sheet is matched by exam rolls or class rolls", () => {
  const records = (rolls: string[]) => rolls.map((roll) => ({ roll, mark: "1" }));
  assert.equal(rollsOf(records(["1001", "1002"]), students).get("1003"), "1003");
  assert.equal(rollsOf(records(["51", "52"]), students).get("53"), "1003");
  assert.equal(rollsOf([], students).get("1003"), "1003");
});

test("counts the students who wait for the 3rd examiner", () => {
  const sheets = [sheet("examiner1", ["50", "50", "20"]), sheet("examiner2", ["30", "20", "20"])];
  const third = sheet("examiner3", ["40", ""]);
  assert.equal(waitingForThird(courseResult(course("theory"), students, sheets)), 2);
  assert.equal(waitingForThird(courseResult(course("theory"), students, [...sheets, third])), 1);
});
