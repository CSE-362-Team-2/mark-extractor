# Documents API Documentation

Uploads, extraction jobs and the document library. Every endpoint needs `Authorization: Bearer <token>` (see [auth.md](auth.md)). A document of another user answers `404`, exactly like one that does not exist.

Errors always have this shape:

```json
{ "errCode": 304, "errMsg": "Choose a PDF, PNG, JPEG, TIFF, BMP, or WebP file" }
```

## Status of a document

| Status | Meaning | Next |
| :-- | :-- | :-- |
| `queued` | Waiting for its turn | `processing`, `cancelled` |
| `processing` | The extractor is reading it. `progress` says which page | `ready`, `error`, `cancelling` |
| `cancelling` | A running extraction is being stopped | `cancelled` |
| `cancelled` | Stopped by the user | |
| `ready` | Can be reviewed and exported. `version` starts at 1 | |
| `error` | `error` has a message for the user | |

One document is extracted at a time, in upload order. The queue is in memory: after a server restart, unfinished documents end in `error`. Poll `GET /api/documents/:id` every 2 seconds while the status is one of the first three.

## POST /api/documents

`multipart/form-data`

| Field | Type | Required | Description |
| :-- | :-- | :-- | :-- |
| `file` | `file` | **Yes** | PDF, PNG, JPEG, TIFF, BMP or WebP. At most 50 MB and 50 pages. The content must match the extension |
| `force_ocr` | `"true"` | No | Read the page images even if the PDF contains text |
| `password` | `string` | No | For protected PDFs. Kept in memory until the extraction ends, never stored |

1. Success (`202 Accepted`): `{ "document": DocumentDetail }` with the status `queued`

2. Failure

| Status | `errCode` | Meaning |
| :-- | :-- | :-- |
| 400 | 303 | No file |
| 400 | 305 | Empty file |
| 413 | 306 | Larger than 50 MB |
| 415 | 304 | Unsupported extension |
| 415 | 307 | The content does not match the extension |

A wrong password, a damaged file or too many pages are found by the extractor, so they end in the status `error` instead.

## GET /api/documents

The user's documents, newest first.

```json
{
  "documents": [
    {
      "id": "13f3ac66-bb80-40a9-8270-7ef20462aec2",
      "filename": "sample-marksheet.pdf",
      "status": "ready",
      "progress": "Extraction complete. Review your results.",
      "error": null,
      "version": 1,
      "page_count": 1,
      "row_count": 12,
      "review_count": 0,
      "created_at": "2026-12-27T18:00:00.000Z",
      "updated_at": "2026-12-27T18:00:01.000Z"
    }
  ],
  "count": 1
}
```

`review_count` is the number of rows with issues.

## GET /api/documents/:id

`{ "document": DocumentDetail }`: the summary above plus the following. `pages` and `records` are empty until the document is `ready`.

```json
{
  "max_mark": null,
  "absent_codes": [],
  "allow_fractions": true,
  "warnings": [],
  "export_columns": null,
  "verified_count": 0,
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

A page as PNG, as the extractor saw it (scans are straightened). Sent with `Cache-Control: private`. `<img>` cannot send the token, so load it with `apiBlob()` in the client.

Errors: `404` code `300`, `404` code `312` if there is no such page, `404` code `313` if the stored file is missing.

## Tests

`tests/postman/documents.json` needs the extractor and uploads files from `tests/fixtures/`:

```bash
pnpm dlx newman@6 run tests/postman/documents.json --working-dir tests/fixtures
```
