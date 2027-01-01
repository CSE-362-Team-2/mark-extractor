import ExcelJS from "exceljs";
import type {
  Course,
  CourseRow,
  Semester,
  SlotInfo,
  Student,
} from "../types/semesterType.js";
import { GRADES, MAX_DIFFERENCE, ordinal } from "./marks.js";

// The sheets follow the department's result workbook cell by cell: same
// positions, same headings, and live formulas that refer to the Students sheet.

const UNIVERSITY = "JAHANGIRNAGAR UNIVERSITY";
const DEPARTMENT = "Department of Computer Science and Engineering";
const QUESTION_COUNT = 15;

// Row of the first student on each kind of sheet.
const STUDENTS_START = 8;
const COURSE_START = 9;
const CGPA_START = 6;

type Style = "thin" | "medium";

const titleOf = (semester: Semester): string =>
  `${ordinal(semester.year_of_study)} Year ${ordinal(semester.semester_number)} Semester ` +
  `B.Sc. (Hons') Final Examination ${semester.exam_year}`;

// "CSE-303" on the tab, "CSE 303" in a heading.
const spaced = (code: string) => code.replace("-", " ");

const border = (style: Style): Partial<ExcelJS.Borders> => ({
  top: { style },
  left: { style },
  bottom: { style },
  right: { style },
});

const write = (
  sheet: ExcelJS.Worksheet,
  address: string,
  value: ExcelJS.CellValue,
  { bold = false, size = 12, line, left = false, fill }: {
    bold?: boolean;
    size?: number;
    line?: Style;
    left?: boolean;
    fill?: string;
  } = {},
) => {
  const cell = sheet.getCell(address);
  cell.value = value;
  cell.font = { name: "Times New Roman", size, bold };
  cell.alignment = {
    horizontal: left ? "left" : "center",
    vertical: "middle",
    wrapText: bold,
  };
  if (line) cell.border = border(line);
  if (fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
};

// `result` is shown until the program calculates the formula itself.
const formula = (text: string, result: string | number): ExcelJS.CellFormulaValue => ({
  formula: text,
  result,
});

const pageSetup = (landscape = false): Partial<ExcelJS.PageSetup> => ({
  paperSize: 9, // A4
  orientation: landscape ? "landscape" : "portrait",
  fitToPage: true,
  fitToWidth: 1,
  fitToHeight: 0,
  horizontalCentered: true,
});

const heading = (sheet: ExcelJS.Worksheet, from: string, to: string, lines: string[]) =>
  lines.forEach((line, index) => {
    const row = index + 2;
    sheet.mergeCells(`${from}${row}:${to}${row}`);
    write(sheet, `${from}${row}`, line, {
      bold: index === 0 || index === 3,
      size: index === 0 ? 14 : 12,
    });
  });

const widths = (sheet: ExcelJS.Worksheet, sizes: Record<string, number>) => {
  for (const [column, width] of Object.entries(sizes)) {
    sheet.getColumn(column).width = width;
  }
};

const addStudents = (book: ExcelJS.Workbook, title: string, students: Student[]) => {
  const sheet = book.addWorksheet("Students", { pageSetup: pageSetup() });
  heading(sheet, "A", "E", [UNIVERSITY, DEPARTMENT, title]);
  widths(sheet, { A: 5.6, B: 8.4, C: 13.3, D: 16.6, E: 34 });
  sheet.getRow(STUDENTS_START - 1).height = 52.5;
  ["Sl. No.", "Class roll", "Exam Roll", "Name"].forEach((text, index) =>
    write(sheet, `${"BCDE"[index]}${STUDENTS_START - 1}`, text, {
      bold: true,
      line: "thin",
    }),
  );
  students.forEach((student, index) => {
    const row = STUDENTS_START + index;
    write(sheet, `B${row}`, index + 1, { line: "thin" });
    write(sheet, `C${row}`, rollValue(student.class_roll), { line: "thin" });
    write(sheet, `D${row}`, rollValue(student.exam_roll), { line: "thin" });
    write(sheet, `E${row}`, student.name || null, { line: "thin", left: true });
  });
};

// A number, unless that would change it (leading zeros, more than 15 digits).
const rollValue = (roll: string): string | number | null => {
  if (!roll) return null;
  return String(Number(roll)) === roll && roll.length <= 15 ? Number(roll) : roll;
};

type Column = {
  column: string;
  title: string;
  value: (row: CourseRow, line: number) => ExcelJS.CellValue;
};

const mark = (row: CourseRow, slot: SlotInfo["id"]) => row.marks[slot]?.value ?? 0;

// 3rd examiner: the mark itself plus the closer one of the other two.
const averageFormula = (n: number) => {
  const first = `ROUND(ABS(F${n}-I${n}),4)`;
  const second = `ROUND(ABS(G${n}-I${n}),4)`;
  return (
    `IF(H${n}<=${MAX_DIFFERENCE},(F${n}+G${n})/2,` +
    `(I${n}+IF(${first}<${second},F${n},IF(${first}>${second},G${n},MAX(F${n},G${n}))))/2)`
  );
};

// Where each course type keeps its table, and which column has the total.
const LAYOUTS: Record<
  Course["type"],
  {
    first: string;
    last: string;
    serial: [string, string, string];
    totalMarks: number;
    total: string;
    widths: Record<string, number>;
    columns: Column[];
  }
> = {
  viva: {
    first: "A",
    last: "P",
    serial: ["H", "I", "J"],
    totalMarks: 100,
    total: "L",
    widths: {
      A: 3.9, B: 10, D: 6, F: 9.3, H: 8, I: 12.3, J: 24.3, L: 13.9, M: 21.6, N: 1,
      O: 0.4, P: 1.4,
    },
    columns: [
      { column: "L", title: "Total\n(100 Marks)", value: (row) => mark(row, "viva") },
    ],
  },
  theory: {
    first: "B",
    last: "K",
    serial: ["B", "C", "D"],
    totalMarks: 60,
    total: "K",
    widths: {
      A: 4.3, B: 6.6, C: 10.4, D: 18.9, E: 11.6, F: 12.9, G: 12.9, H: 8.7, I: 12.9,
      J: 11.6, K: 12.7,
    },
    columns: [
      { column: "E", title: "Tutorial\n(40 Marks)", value: (row) => mark(row, "tutorial") },
      {
        column: "F",
        title: "1st Examiner\n(60 Marks)",
        value: (row) => mark(row, "examiner1"),
      },
      {
        column: "G",
        title: "2nd Examiner\n(60 Marks)",
        value: (row) => mark(row, "examiner2"),
      },
      {
        column: "H",
        title: "Diff.",
        value: (row, n) => formula(`ROUND(ABS(F${n}-G${n}),4)`, row.difference ?? 0),
      },
      {
        column: "I",
        title: "3rd Examiner\n(60 Marks)",
        value: (row) => (row.third_needed ? mark(row, "examiner3") : null),
      },
      {
        column: "J",
        title: "Average\n(60 Marks)",
        value: (row, n) => formula(averageFormula(n), row.average ?? 0),
      },
      {
        column: "K",
        title: "Total\n(100 Marks)",
        value: (row, n) => formula(`ROUND(E${n}+J${n},4)`, row.total ?? 0),
      },
    ],
  },
  lab: {
    first: "B",
    last: "G",
    serial: ["B", "C", "D"],
    totalMarks: 100,
    total: "G",
    widths: { A: 4.3, B: 8, C: 12, D: 18.9, E: 13, F: 13, G: 13 },
    columns: [
      { column: "E", title: "Tutorial\n(60 Marks)", value: (row) => mark(row, "tutorial") },
      { column: "F", title: "Final\n(40 Marks)", value: (row) => mark(row, "final") },
      {
        column: "G",
        title: "Total\n(100 Marks)",
        value: (row, n) => formula(`ROUND(E${n}+F${n},4)`, row.total ?? 0),
      },
    ],
  },
};

const addCourse = (
  book: ExcelJS.Workbook,
  title: string,
  course: Course,
  rows: CourseRow[],
) => {
  const layout = LAYOUTS[course.type];
  const sheet = book.addWorksheet(course.code, { pageSetup: pageSetup() });
  widths(sheet, layout.widths);
  heading(sheet, layout.first, layout.last, [
    UNIVERSITY,
    DEPARTMENT,
    title,
    `${spaced(course.code)}: ${course.name}`,
    `Total Marks: ${layout.totalMarks}`,
  ]);
  [UNIVERSITY, DEPARTMENT, title].forEach((text, index) => {
    sheet.getCell(`${layout.first}${index + 2}`).value = formula(
      `Students!A${index + 2}`,
      text,
    );
  });
  if (course.type === "viva") {
    // Empty spacers in the department's sheet.
    for (const column of ["C", "E", "G", "K"]) sheet.getColumn(column).hidden = true;
  }

  const style = { bold: true, line: "medium" } as const;
  sheet.getRow(COURSE_START - 1).height = 60.75;
  ["Sl. No.", "Class roll", "Exam Roll"].forEach((text, index) =>
    write(sheet, `${layout.serial[index]}${COURSE_START - 1}`, text, style),
  );
  for (const { column, title: text } of layout.columns) {
    write(sheet, `${column}${COURSE_START - 1}`, text, style);
  }
  rows.forEach((row, index) => {
    const line = COURSE_START + index;
    const values = [index + 1, rollValue(row.class_roll), rollValue(row.exam_roll)];
    values.forEach((value, position) =>
      write(
        sheet,
        `${layout.serial[position]}${line}`,
        // A reference to an empty cell would show 0.
        value === null
          ? null
          : formula(`Students!${"BCD"[position]}${STUDENTS_START + index}`, value),
        { line: "medium" },
      ),
    );
    for (const { column, value } of layout.columns) {
      write(sheet, `${column}${line}`, value(row, line), { line: "medium" });
    }
  });
  if (course.type === "theory" && rows.length) {
    sheet.addConditionalFormatting({
      ref: `H${COURSE_START}:H${COURSE_START + rows.length - 1}`,
      rules: [
        {
          type: "cellIs",
          operator: "greaterThan",
          priority: 1,
          formulae: [MAX_DIFFERENCE],
          style: {
            fill: { type: "pattern", pattern: "solid", bgColor: { argb: "FFF4C7C3" } },
          },
        },
      ],
    });
  }
};

const addCgpa = (
  book: ExcelJS.Workbook,
  courses: { course: Course; rows: CourseRow[] }[],
  students: Student[],
  cgpa: (number | null)[],
) => {
  const sheet = book.addWorksheet("CGPA", { pageSetup: pageSetup(true) });
  const letter = (index: number) => sheet.getColumn(index).letter;
  const firstCourse = 6;
  const average = letter(firstCourse + courses.length);
  const from = letter(firstCourse + courses.length + 2);
  const point = letter(firstCourse + courses.length + 3);

  widths(sheet, { A: 4, B: 9, C: 11.7, D: 13, E: 34, [average]: 9.1 });
  courses.forEach((_, index) => (sheet.getColumn(firstCourse + index).width = 10.5));
  const titles = ["Sl. No.", "Class Roll", "Exam Roll", "Name"];
  titles.push(...courses.map(({ course }) => spaced(course.code)), "CGPA");
  titles.forEach((text, index) => {
    const column = letter(index + 2);
    sheet.mergeCells(`${column}4:${column}5`);
    write(sheet, `${column}4`, text, { bold: true, line: "medium", fill: "FFFFE599" });
  });

  const last = CGPA_START + GRADES.length - 1;
  sheet.mergeCells(`${from}4:${point}5`);
  write(sheet, `${from}4`, "LOOKUP", { bold: true, size: 11, line: "medium", fill: "FFB6D7A8" });
  GRADES.forEach(([total, value], index) => {
    write(sheet, `${from}${CGPA_START + index}`, total, { size: 11, line: "medium" });
    write(sheet, `${point}${CGPA_START + index}`, value, { size: 11, line: "medium" });
  });

  const credits = courses.map(({ course }) => course.credit);
  const creditSum = credits.reduce((sum, credit) => sum + credit, 0);
  students.forEach((student, index) => {
    const line = CGPA_START + index;
    const source = STUDENTS_START + index;
    const line1 = { line: "medium" } as const;
    write(sheet, `B${line}`, formula(`Students!B${source}`, index + 1), line1);
    const details = [
      rollValue(student.class_roll),
      rollValue(student.exam_roll),
      student.name || null,
    ];
    details.forEach((value, position) =>
      write(
        sheet,
        `${"CDE"[position]}${line}`,
        value === null ? null : formula(`Students!${"CDE"[position]}${source}`, value),
        { line: "medium", left: position === 2 },
      ),
    );
    courses.forEach(({ course, rows }, position) => {
      const { total } = LAYOUTS[course.type];
      write(
        sheet,
        `${letter(firstCourse + position)}${line}`,
        formula(`'${course.code}'!${total}${COURSE_START + index}`, rows[index].total ?? 0),
        line1,
      );
    });
    const totals = `${letter(firstCourse)}${line}:${letter(firstCourse + courses.length - 1)}${line}`;
    const table = (column: string) => `$${column}$${CGPA_START}:$${column}$${last}`;
    write(
      sheet,
      `${average}${line}`,
      formula(
        `ROUND(SUMPRODUCT(IFERROR(LOOKUP(${totals},${table(from)},${table(point)}),0),` +
          `{${credits.join(",")}})/${creditSum},2)`,
        cgpa[index] ?? 0,
      ),
      line1,
    );
  });
};

const toBuffer = async (book: ExcelJS.Workbook): Promise<ArrayBuffer> => {
  // Recalculate on opening, so the formulas never show an old result.
  book.calcProperties.fullCalcOnLoad = true;
  return (await book.xlsx.writeBuffer()) as ArrayBuffer;
};

// One course gives Students + that course. With `cgpa`, the CGPA sheet is added.
export const resultWorkbook = ({
  semester,
  students,
  courses,
  cgpa,
}: {
  semester: Semester;
  students: Student[];
  courses: { course: Course; rows: CourseRow[] }[];
  cgpa: (number | null)[] | null;
}): Promise<ArrayBuffer> => {
  const book = new ExcelJS.Workbook();
  const title = titleOf(semester);
  addStudents(book, title, students);
  for (const { course, rows } of courses) addCourse(book, title, course, rows);
  if (cgpa) addCgpa(book, courses, students, cgpa);
  return toBuffer(book);
};

export const studentTemplate = (): Promise<ArrayBuffer> => {
  const book = new ExcelJS.Workbook();
  const blank = { class_roll: "", exam_roll: "", name: "" };
  addStudents(
    book,
    "Fill in the class roll, exam roll and name of every student",
    Array.from({ length: 60 }, () => blank),
  );
  return toBuffer(book);
};

// Can be filled in with Excel, or printed, filled in by hand and scanned.
export const marksheetTemplate = (
  semester: Semester,
  course: Course,
  slot: SlotInfo,
  students: Student[],
): Promise<ArrayBuffer> => {
  const examiner = slot.id.startsWith("examiner");
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(slot.label, {
    pageSetup: { ...pageSetup(examiner), printTitlesRow: "7:7" },
  });
  const total = `Total (${slot.max_mark})`;
  const columns = examiner
    ? [
        "Exam Roll",
        ...Array.from({ length: QUESTION_COUNT }, (_, index) => `Q${index + 1}`),
        total,
      ]
    : slot.id === "tutorial"
      ? ["Class Roll", "Exam Roll", "CT", "Attendance", total]
      : ["Class Roll", "Exam Roll", `Marks (${slot.max_mark})`];
  const letter = (index: number) => sheet.getColumn(index + 1).letter;
  const last = letter(columns.length - 1);

  heading(sheet, "A", last, [
    UNIVERSITY,
    titleOf(semester),
    `${spaced(course.code)}: ${course.name}`,
    slot.label,
  ]);
  const header = 7;
  sheet.getRow(header).height = 30;
  columns.forEach((text, index) => {
    write(sheet, `${letter(index)}${header}`, text, { bold: true, line: "thin" });
    const question = examiner && index > 0 && index < columns.length - 1;
    sheet.getColumn(index + 1).width = question ? 6.5 : 15;
  });
  students.forEach((student, index) => {
    const row = header + 1 + index;
    // Enough room for handwriting.
    sheet.getRow(row).height = 24;
    columns.forEach((text, position) => {
      let value: ExcelJS.CellValue = null;
      if (text === "Exam Roll") value = rollValue(student.exam_roll);
      if (text === "Class Roll") value = rollValue(student.class_roll);
      if (text === total) {
        const parts = examiner
          ? `B${row}:${letter(columns.length - 2)}${row}`
          : `C${row}:D${row}`;
        // Stays blank until something is filled in.
        value = formula(`IF(COUNT(${parts})=0,"",SUM(${parts}))`, "");
      }
      write(sheet, `${letter(position)}${row}`, value, { line: "thin" });
    });
  });
  sheet.views = [{ state: "frozen", ySplit: header }];
  return toBuffer(book);
};

