# Documents API Documentation

A document is one uploaded marksheet of a course: its status, pages, rows and files. It is uploaded with [`POST /api/courses/:id/documents/:slot`](courses.md#post-apicoursesiddocumentsslot). Every endpoint needs `Authorization: Bearer <token>` (see [auth.md](auth.md)). A document of another user answers `404`, exactly like one that does not exist.

Errors always have this shape:

```json
{ "errCode": 300, "errMsg": "Document not found" }
```

## Status of a document

| Status | Meaning | Next |
| :-- | :-- | :-- |
| `queued` | Waiting for its turn | `processing`, `cancelled` |
| `processing` | The extractor is reading it. `progress` says which page | `ready`, `error`, `cancelling` |
| `cancelling` | A running extraction is being stopped | `cancelled` |
| `cancelled` | Stopped by the user | |
| `ready` | Can be reviewed. `version` starts at 1 | |
| `error` | `error` has a message for the user | |

One document is extracted at a time, in upload order. The queue is in memory: after a server restart, unfinished documents end in `error`. Poll `GET /api/documents/:id` every 2 seconds while the status is one of the first three.

## GET /api/documents/:id

`{ "document": DocumentDetail }`. `pages` and `records` are empty until the document is `ready`. `review_count` is the number of rows with issues.

```json
{
  "id": "13f3ac66-bb80-40a9-8270-7ef20462aec2",
  "course_id": "a41b0c52-5f0e-4a56-8f5e-0c8f3f1d2b11",
  "slot": "tutorial",
  "semester_id": "6f0c7d1e-94c3-4f6b-9a3a-5d0e8b7c6a22",
  "course": { "code": "CSE-301", "name": "Economics" },
  "filename": "sample-marksheet.pdf",
  "status": "ready",
  "progress": "Extraction complete. Review your results.",
  "error": null,
  "version": 1,
  "page_count": 1,
  "row_count": 12,
  "review_count": 0,
  "verified_count": 0,
  "max_mark": 40,
  "warnings": [],
  "created_at": "2026-12-27T18:00:00.000Z",
  "updated_at": "2026-12-27T18:00:01.000Z",
  "pages": [
    {
      "number": 1,
      "method": "PDF text",
      "width": 1654,
      "height": 2339,
      "layout": {
        "roll": [0.16, 0.269],
        "mark": [0.705, 0.899],
        "top": 0.14,
        "bottom": 0.511,
        "label": "Total (40)",
        "max_mark": 40,
        "automatic": true
      },
      "mark_candidates": [],
      "notes": []
    }
  ],
  "records": [
    {
      "id": "p1-r1",
      "page": 1,
      "roll": "1001",
      "mark": "31",
      "raw_roll": "1001",
      "raw_mark": "31",
      "box": [0.16, 0.14, 0.899, 0.171],
      "method": "PDF text",
      "confidence": 1,
      "max_mark": 40,
      "reviewed": false,
      "issues": [],
      "status": "Ready"
    }
  ]
}
```

`method` is `PDF text`, `Spreadsheet`, `Local OCR` or `Manual`. `max_mark` of the document comes from its slot and is the limit for every row.

`status` of a record is `Needs review` if it has issues, else `Reviewed` if it was reviewed, else `Ready`.

Errors: `404` code `300`.

## POST /api/documents/:id/cancel

Returns `{ "document": DocumentDetail }`. A `queued` document is `cancelled` at once. A `processing` one becomes `cancelling`, and `cancelled` as soon as its request to the extractor is closed.

Errors: `404` code `300`, `409` code `310` if the extraction is no longer running.

## DELETE /api/documents/:id

Deletes the document with its rows, pages and files. Success is `204 No Content`.

Errors: `404` code `300`, `409` code `311` while the extraction is active: cancel it first.

## GET /api/documents/:id/source

The uploaded file, as a download. Sent with `Cache-Control: private`.

Errors: `404` code `300`, `404` code `313` if the stored file is missing.

## GET /api/documents/:id/pages/:number

A page as PNG, as the extractor saw it. Scans are straightened, and spreadsheets are drawn as a table. Sent with `Cache-Control: private`. `<img>` cannot send the token, so load it with `apiBlob()` in the client.

Errors: `404` code `300`, `404` code `312` if there is no such page, `404` code `313` if the stored file is missing.

## Tests

`tests/postman/documents.json` needs the extractor and uploads files from `tests/fixtures/`:

```bash
pnpm dlx newman@6 run tests/postman/documents.json --working-dir tests/fixtures
```
