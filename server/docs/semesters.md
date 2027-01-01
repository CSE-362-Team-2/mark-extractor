# Semesters API Documentation

A semester holds the student list and the courses, and produces the CGPA. Every endpoint needs `Authorization: Bearer <token>` (see [auth.md](auth.md)). A semester of another user answers `404`, exactly like one that does not exist.

Errors always have this shape:

```json
{ "errCode": 501, "errMsg": "Enter a batch of up to 20 characters" }
```

## Fields of a semester

| Field | Type | Rules |
| :-- | :-- | :-- |
| `batch` | `string` | Up to 20 characters, such as `53` |
| `year_of_study` | `number` | 1 to 4 |
| `semester_number` | `number` | 1 or 2 |
| `exam_year` | `number` | 2000 to 2100 |

## GET /api/semesters

The user's semesters, newest first, with the courses for searching.

```json
{
  "semesters": [
    {
      "id": "6f0c…",
      "batch": "53",
      "year_of_study": 3,
      "semester_number": 1,
      "exam_year": 2025,
      "student_count": 12,
      "courses": [{ "id": "a41b…", "code": "CSE-301", "name": "Economics" }]
    }
  ]
}
```

## GET /api/semesters/template

An empty student list as an Excel file.

## POST /api/semesters

`multipart/form-data` with the four fields above and `file`, the student list as `.xlsx` or `.csv`. The list needs the headings **Exam Roll** and **Name**; **Class Roll** is used when it is there. Rows above the heading are ignored.

Success is `201 Created` with `{ "semester": … }`.

| Status | `errCode` | Meaning |
| :-- | :-- | :-- |
| 400 | 501, 502, 503, 504 | Batch, year, semester or exam year is invalid |
| 400 | 303, 305 | No file, empty file |
| 413 | 306 | Larger than 50 MB |
| 415 | 304, 307 | Not an Excel or CSV file, or the content does not match |
| 422 | 364 | The list cannot be used. `errMsg` says why: no headings, a missing, invalid or repeated exam roll |
| 503 | 365 | The extractor is unavailable |

## GET /api/semesters/:id

`{ semester, students, courses }`. Students are `{ class_roll, exam_roll, name }` in the order of the list. Each course has its `slots` and uploaded `documents`, as in [courses.md](courses.md), and `waiting_count`: how many students still need a 3rd examiner's mark.

Errors of every endpoint with an `:id`: `404` code `500`.

## PATCH /api/semesters/:id

JSON with all four fields. Returns `{ "semester": … }`. Errors: `400` codes `350`, `501` to `504`.

## PUT /api/semesters/:id/students

`multipart/form-data` with `file`. Replaces the whole list and checks the rolls of every marksheet again. Corrections to marksheets stay. Returns `{ "students": [ … ] }`.

| Status | `errCode` | Meaning |
| :-- | :-- | :-- |
| 409 | 511 | A marksheet is still being read |
| 409 | 512 | A marksheet changed in the meantime. Try again |

The file errors are the same as for `POST /api/semesters`.

## DELETE /api/semesters/:id

Deletes the semester with its students, courses, marksheets and files. `204 No Content`. Errors: `409` code `311` while a marksheet is being read.

## POST /api/semesters/:id/courses

| Field | Type | Rules |
| :-- | :-- | :-- |
| `code` | `string` | Letters and digits. `cse 303` becomes `CSE-303` |
| `name` | `string` | Up to 120 characters |
| `type` | `string` | `theory`, `lab` or `viva` |
| `credit` | `number` | Above 0 up to 20, in steps of 0.25 |

Success is `201 Created` with `{ "course": … }`. Errors: `400` codes `521` (code), `522` (name), `523` (type), `524` (credit), `409` code `525` (the semester already has this code).

## GET /api/semesters/:id/results

The totals and the CGPA. It can be called at any time; missing values are `null`.

```json
{
  "semester": { "…": "…" },
  "courses": [
    { "id": "a41b…", "code": "CSE-301", "credit": 3, "problems": [], "notices": [] }
  ],
  "rows": [
    { "class_roll": "301", "exam_roll": "1001", "name": "Amina Example", "totals": [83.5], "cgpa": 4 }
  ],
  "problems": [],
  "final": true
}
```

`totals` has one value per course, in the same order. `final` is true when neither the semester nor a course has `problems`.

## GET /api/semesters/:id/export

The result workbook: **Students**, one sheet per course, and **CGPA**. Errors: `409` code `513` until the results are final.

## Tests

`tests/postman/semesters.json` and `tests/postman/results.json`. The rules for marks also have unit tests: `pnpm test`.
