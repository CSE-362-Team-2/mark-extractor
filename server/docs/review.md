# Review API Documentation

Correcting rows, validation settings and re-extraction. Every endpoint needs `Authorization: Bearer <token>` (see [auth.md](auth.md)) and a JSON body, and returns the whole updated `{ "document": DocumentDetail }` (see [documents.md](documents.md#get-apidocumentsid)).

## Versions

Every body contains `version`, the `version` of the document the user was looking at. A successful change increments it. If the document was changed in the meantime, nothing is saved and the answer is `409`: load the document again and let the user decide.

After each change **all** rows are validated again by the extractor, because one edit can create or clear a duplicate on another row. If the extractor is unavailable, the answer is `503` and nothing is changed.

## Errors of every endpoint

| Status | `errCode` | Meaning |
| :-- | :-- | :-- |
| 400 | 350 | The body is not a JSON object |
| 400 | 351 | `version` is missing or not a positive integer |
| 401 | 200, 201 | Missing or invalid token |
| 404 | 300 | No such document, or it belongs to another user |
| 409 | 301 | The document is not `ready` |
| 409 | 302 | `version` is stale |
| 422 | 364 | The extractor rejected the request. `errMsg` says why |
| 503 | 365 | The extractor is unavailable |

```json
{ "errCode": 302, "errMsg": "This document changed in another tab. Refresh it before saving your changes" }
```

## PATCH /api/documents/:id/rows/:rowId

| Field | Type | Required | Description |
| :-- | :-- | :-- | :-- |
| `version` | `number` | **Yes** | Current version |
| `roll` | `string` | **Yes** | At most 64 characters |
| `mark` | `string` | **Yes** | At most 64 characters. Blank stays blank, it never becomes 0 |
| `reviewed` | `boolean` | No | Default `true` |

```json
{ "version": 4, "roll": "007", "mark": "32.5", "reviewed": true }
```

Success is `200 OK`. `raw_roll` and `raw_mark` keep the original reading. Invalid values such as a duplicate roll are saved and reported in the `issues` of the rows.

Errors: `400` code `352` (roll or mark), `400` code `353` (`reviewed`), `404` code `356` (no such row).

## POST /api/documents/:id/rows

The same body plus `page`, the number of the page the student is on.

```json
{ "version": 5, "page": 2, "roll": "050", "mark": "25", "reviewed": true }
```

Success is `201 Created`. The row is the last one in `records`:

```json
{
  "id": "manual-3f0c7f0e-1a52-4c0b-9b0e-0f6f3f1f7a11",
  "page": 2,
  "roll": "050",
  "mark": "25",
  "raw_roll": "",
  "raw_mark": "",
  "box": [0, 0, 1, 1],
  "method": "Manual",
  "confidence": 1,
  "max_mark": 40,
  "reviewed": true,
  "issues": [],
  "status": "Reviewed"
}
```

Errors: `400` codes `352` and `353` as above, `400` code `354` (`page` is not a page number), `404` code `355` (no such page).

## DELETE /api/documents/:id/rows/:rowId

```json
{ "version": 6 }
```

Success is `200 OK`. Corrected export values of the row are removed too. Errors: `404` code `356`.

## PATCH /api/documents/:id/settings

An omitted field stays unchanged.

| Field | Type | Required | Description |
| :-- | :-- | :-- | :-- |
| `version` | `number` | **Yes** | Current version |
| `max_mark` | `number \| null` | No | Positive. `null` clears it, so the maximum in the column header applies |
| `absent_codes` | `string[]` | No | Accepted instead of a mark. At most 20 of at most 16 characters. Trimmed and de-duplicated |
| `allow_fractions` | `boolean` | No | Accept marks like `12/15` |

```json
{ "version": 7, "max_mark": null, "absent_codes": ["AB", "W"] }
```

Success is `200 OK`. Errors: `400` codes `357` (`max_mark`), `358` (`absent_codes`), `359` (`allow_fractions`).

## POST /api/documents/:id/reextract

Reads rows from the stored pages again. This replaces edits, verification and manual rows on the affected pages.

| Field | Type | Required | Description |
| :-- | :-- | :-- | :-- |
| `version` | `number` | **Yes** | Current version |
| `page` | `number` | **Yes** | The page the user is looking at |
| `scope` | `string` | **Yes** | `page`: only this page. `all`: use these columns on every page. `auto`: detect the columns of every page again |
| `layout` | `object` | Unless `auto` | The columns. Positions are fractions of the page from 0 to 1 |

```json
{
  "version": 8,
  "page": 1,
  "scope": "page",
  "layout": {
    "roll": [0.159, 0.293],
    "mark": [0.663, 0.915],
    "top": 0.135,
    "bottom": 0.459,
    "label": "Total (40)",
    "max_mark": 40
  }
}
```

The roll column must be left of the marks column without overlap, and `top` above `bottom`. `label`, `max_mark` and `automatic` are optional.

Success is `200 OK`. Corrected export values are cleared for the replaced rows, and the Roll and Marks columns of a saved export layout move to the new position.

| Status | `errCode` | Meaning |
| :-- | :-- | :-- |
| 400 | 354 | `page` is not a page number |
| 400 | 360 | Unknown `scope` |
| 400 | 361 | `layout` is missing |
| 400 | 362 | The columns or the row area are invalid |
| 400 | 363 | `label`, `max_mark` or `automatic` is invalid |
| 404 | 313 | A stored page image is missing |
| 404 | 355 | No such page |

## Tests

`tests/postman/review.json` needs the extractor and the demo user from `pnpm seed`. It can be run repeatedly and leaves `demo-review.pdf` as it was extracted:

```bash
pnpm dlx newman@6 run tests/postman/review.json
```
