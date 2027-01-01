# 7. Results and workbook

[Handbook](README.md) · Previous: [Review and concurrency](06-review-and-concurrency.md) · Next: [Extractor: the service](08-extractor-service.md)

Checked marksheets become totals, a CGPA and an Excel workbook. Three files do the work, and none of them knows about HTTP or SQL:

| File | Job |
| :-- | :-- |
| `utils/marks.ts` | The rules: slots, 3rd examiner, grade points, CGPA |
| `utils/results.ts` | Puts marks and students together, and lists what is still open |
| `utils/workbook.ts` | Draws the Excel files |

Because they only take data and return data, they are easy to test without a database ([chapter 12](12-testing-and-devops.md#tests)).

## The marks of each course type

| Type | Total of 100 |
| :-- | :-- |
| Viva | The viva mark |
| Lab | Tutorial (60) + final (40) |
| Theory | Tutorial (40) + average of the examiners (60) |

[`server/src/utils/marks.ts`](../../server/src/utils/marks.ts)

```ts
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
```

`SLOTS` is the only place that lists the marksheets of a type. The upload, the course page, the templates and the results all use it.

## The 3rd examiner

Two examiners mark every theory paper. If they differ by **more than 20%**, which is 12 of the 60 marks, a third one decides.

[`server/src/utils/marks.ts`](../../server/src/utils/marks.ts)

```ts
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
```

| 1st | 2nd | Difference | 3rd | Counts | Average |
| :-- | :-- | :-- | :-- | :-- | :-- |
| 48 | 45 | 3 | | 48 and 45 | 46.5 |
| 42 | 30 | 12 | | 42 and 30: exactly 12 is not more than 12 | 36 |
| 50 | 34 | 16 | 42 | Both are 8 away, so the greater one: 42 and 50 | 46 |
| 50 | 30 | 20 | 32 | 32 and 30, the closer one | 31 |

**Why round inside a comparison?** In binary floating point, `45.1 − 33.1` is `12.000000000000002`. Without rounding, this student would be sent to a 3rd examiner because of a calculation error. A unit test covers exactly this case.

## Putting marks and students together

`courseResult` starts from the **student list**, not from the marksheets. So every student appears exactly once and in the right order, whatever the files contain.

A marksheet may list exam rolls or class rolls. We count which of the two lists matches more rows and use that one for the whole sheet. Deciding for each row would be dangerous: class roll 301 of one student could be the exam roll of another.

**What counts as 0?** A blank mark, a dash and `AB`. That is the rule we were given, but a blank can also be a reading error. So each blank is listed as a **notice**: "1 student without a mark, counted as 0 (1009)".

**One exception:** a needed 3rd mark that is missing is never 0. It would lower the average of a student who is only waiting for a mark.

## Problems and notices

| | Blocks the result? | Examples |
| :-- | :-- | :-- |
| **Problem** | Yes | A marksheet is missing, rows need a look, a roll is unknown, the 3rd mark is needed |
| **Notice** | No | Students counted as 0, a 3rd mark that is not used |

The result is **final** when no course has a problem. Until then the page shows provisional totals, and the download answers 409. The button in the browser is disabled too, but the server decides.

## The CGPA

Each total gives a grade point, and the CGPA is their average weighted by credit:

[`server/src/utils/marks.ts`](../../server/src/utils/marks.ts)

```ts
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
```

```
total 83.5 in a 3-credit course   -> 4.00 × 3 = 12.00
total 79.5 in a 3-credit course   -> 3.75 × 3 = 11.25
total 87   in a 1-credit lab      -> 4.00 × 1 =  4.00
total 82   in a 1-credit viva     -> 4.00 × 1 =  4.00
CGPA = 31.25 / 8 = 3.90625, rounded to 3.91
```

A total is not rounded up first: 79.5 is below 80, so it gives 3.75. The department's workbook behaves the same way.

**Why is nothing of this stored?** If a mark changes, every total that depends on it must change. Calculating them on each request takes a few milliseconds and can never be forgotten.

## The workbook

The workbook follows the department's file: **Students**, one sheet per course, and **CGPA**, with the same headings and column positions. The signature lines are left out.

**Cells contain formulas, not only numbers.** The total of a theory course is `=ROUND(E9+J9,4)`, and the CGPA sheet refers to the course sheets. So the teacher can check how a number came about, and a later correction in Excel updates everything.

[`server/src/utils/workbook.ts`](../../server/src/utils/workbook.ts)

```ts
// 3rd examiner: the mark itself plus the closer one of the other two.
const averageFormula = (n: number) => {
  const first = `ROUND(ABS(F${n}-I${n}),4)`;
  const second = `ROUND(ABS(G${n}-I${n}),4)`;
  return (
    `IF(H${n}<=${MAX_DIFFERENCE},(F${n}+G${n})/2,` +
    `(I${n}+IF(${first}<${second},F${n},IF(${first}>${second},G${n},MAX(F${n},G${n}))))/2)`
  );
};
```

Each formula is saved together with the result that the server calculated. Programs that do not calculate, such as a preview on a phone, still show the right number.

**Now the rules exist twice:** in TypeScript and as Excel formulas. That is a risk, so we checked it: LibreOffice recalculated the complete demo workbook, and every cell agreed with the server.

**Rolls** are written as numbers, so Excel does not complain about "numbers stored as text". A roll with leading zeros stays text, because `007` would become 7.

### Formula injection

A name such as `=HYPERLINK(...)` in a student list must not become a formula. We pass names to the library as plain strings, and it writes a text cell. Only formulas that our own code builds use the formula type.

## Templates

`marksheetTemplate` creates a file for each slot with the students already in it. So nobody types rolls, and our program later finds them without doubt. The rows are high enough for handwriting, and the heading repeats on each printed page.

The template of the 3rd examiner lists only the students who need one, as soon as the first two marksheets are there.

A formula adds up the questions. It shows nothing until something is filled in:

```
=IF(COUNT(B8:P8)=0,"",SUM(B8:P8))
```

Otherwise the printed form would show a 0 in every total.

## Limits we know about

- The split of marks, the limit of 12 and the grade table are constants in the code. Another department would need a change.
- A semester belongs to one teacher. Examiners cannot upload their own marks.
- There is no list of failed courses or retakes. A total below 40 gives 0 points and still counts.
- Whoever has the workbook can change it. It is a file to check and sign, not a protected record.
