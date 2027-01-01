# Courses API Documentation

One course with its marksheets and its result sheet. Every endpoint needs `Authorization: Bearer <token>` (see [auth.md](auth.md)). Courses are created in [semesters.md](semesters.md#post-apisemestersidcourses).

## Marksheets of each type

| Type | Slot | Marks | |
| :-- | :-- | :-- | :-- |
| `viva` | `viva` | 100 | |
| `theory` | `tutorial` | 40 | |
| | `examiner1`, `examiner2` | 60 | |
| | `examiner3` | 60 | Only when the first two differ by more than 12 |
| `lab` | `tutorial` | 60 | |
| | `final` | 40 | |

## GET /api/courses/:id

```json
{
  "course": { "id": "a41b…", "semester_id": "6f0c…", "code": "CSE-301", "name": "Economics", "type": "theory", "credit": 3 },
  "semester": { "…": "…" },
  "slots": [{ "id": "tutorial", "label": "Tutorial", "max_mark": 40 }],
  "documents": [
    { "id": "13f3…", "course_id": "a41b…", "slot": "tutorial", "filename": "tutorial.pdf", "status": "ready", "row_count": 12, "review_count": 0 }
  ],
  "result": {
    "rows": [
      {
        "class_roll": "302", "exam_roll": "1002", "name": "Borhan Sample",
        "marks": { "tutorial": { "value": 36, "text": "36" }, "examiner1": { "value": 50, "text": "50" }, "examiner2": { "value": 34, "text": "34" }, "examiner3": { "value": 42, "text": "42" } },
        "difference": 16, "third_needed": true, "average": 46, "total": 82
      }
    ],
    "problems": [{ "message": "3 rows of the Tutorial marksheet need a look", "document_id": "13f3…" }],
    "notices": ["Tutorial: 1 student without a mark, counted as 0 (1009)"]
  }
}
```

- `problems` must be resolved before the sheet can be downloaded. `notices` are for information.
- A blank mark, a dash and `AB`, `ABS`, `Absent` or `A` have the `value` 0. `text` keeps what was entered.
- A needed but missing 3rd mark is a problem. It never counts as 0.

Errors of every endpoint: `404` code `530`.

## PATCH /api/courses/:id

JSON with `code`, `name`, `type` and `credit`. Returns `{ "course": … }`. Errors: `400` codes `521` to `524`, `409` code `525` (code already used), `409` code `526` (the type cannot change while marksheets are uploaded).

## DELETE /api/courses/:id

Deletes the course, its marksheets and files. `204 No Content`. Errors: `409` code `311` while a marksheet is being read.

## GET /api/courses/:id/template/:slot

An Excel file with the students already filled in. It can be completed in Excel, or printed, filled in by hand and scanned. Examiner sheets have the exam roll, 15 question columns and the total. The template of the 3rd examiner lists only the students who need one, as soon as they are known.

Errors: `404` code `531` (the course type has no such slot).

## POST /api/courses/:id/documents/:slot

Uploads the marksheet of a slot. `multipart/form-data`:

| Field | Type | Required | Description |
| :-- | :-- | :-- | :-- |
| `file` | `file` | **Yes** | XLSX, CSV, PDF, PNG, JPEG, TIFF, BMP or WebP. At most 50 MB and 50 pages |
| `replace` | `"true"` | No | Needed when the slot already has a marksheet. The old one and its corrections are deleted |
| `force_ocr` | `"true"` | No | Read the page images even if the PDF contains text |
| `password` | `string` | No | For protected PDFs. Kept in memory until the extraction ends, never stored |

The sheet needs one column with exam rolls or class rolls, and a marks column to the right of it. Other columns are ignored.

Success is `202 Accepted` with `{ "document": DocumentDetail }` and the status `queued`. Follow it with [`GET /api/documents/:id`](documents.md#get-apidocumentsid).

| Status | `errCode` | Meaning |
| :-- | :-- | :-- |
| 400 | 303, 305 | No file, empty file |
| 404 | 531 | The course type has no such slot |
| 409 | 308 | The slot is occupied and `replace` was not sent |
| 409 | 311 | The current marksheet is still being read |
| 413 | 306 | Larger than 50 MB |
| 415 | 304, 307 | Unsupported extension, or the content does not match it |

A wrong password, a damaged file or too many pages are found by the extractor, so they end in the status `error` instead.

## GET /api/courses/:id/export

An Excel file with **Students** and the sheet of this course. Errors: `409` code `532` while the course has `problems`.

## Tests

`tests/postman/semesters.json` covers courses, `documents.json` uploads and `results.json` the results.
