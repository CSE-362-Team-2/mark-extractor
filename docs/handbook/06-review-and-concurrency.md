# 6. Review and concurrency

[Handbook](README.md) · Previous: [Upload and extraction jobs](05-upload-and-jobs.md) · Next: [Results and workbook](07-results.md)

This chapter contains the most interesting backend idea of the project: how to save safely when the same document is open twice.

## The problem: lost updates

1. Tab A and tab B both load the document.
2. Tab A corrects Amina's mark and saves.
3. Tab B still shows the old data. It corrects Borhan's mark and saves everything it knows.
4. Amina's correction is silently gone.

There are two classic answers:

| | Pessimistic locking | Optimistic locking |
| :-- | :-- | :-- |
| Idea | Lock while someone edits | Let everyone edit, check when saving |
| Good for | Frequent conflicts | Rare conflicts |
| Problem | Someone locks and goes to lunch | The second person must repeat the change |

People rarely edit the same marksheet at once, so we use **optimistic locking with a version number**.

## The version

Each document has a `version`. The client sends the version it saw. The server saves only if it is still the current one, then increases it. A stale version gives **409 Conflict** and changes nothing.

[`server/src/models/documentModel.ts`](../../server/src/models/documentModel.ts)

```ts
export const assertEditable = (document: DocumentRow, version: number): void => {
  if (document.status !== "ready") {
    throw new HttpError(
      409,
      301,
      "Wait for extraction to finish before editing or exporting",
    );
  }
  if (document.version !== version) {
    throw new HttpError(
      409,
      302,
      "This document changed in another tab. Refresh it before saving your changes",
    );
  }
};
```

## `mutate`: the only way to change a document

[`server/src/models/documentModel.ts`](../../server/src/models/documentModel.ts)

```ts
async mutate(
  id: string,
  userId: number,
  version: number,
  fn: (client: PoolClient, document: DocumentRow) => Promise<void>,
): Promise<DocumentDetail> {
  if (!UUID.test(id)) throw new HttpError(404, 300, "Document not found");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const res = await client.query(
      `SELECT * FROM documents WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [id, userId],
    );
    const document: DocumentRow | undefined = res.rows[0];
    if (!document) throw new HttpError(404, 300, "Document not found");
    assertEditable(document, version);
    await fn(client, document);
    await client.query(
      `UPDATE documents SET version = version + 1, updated_at = NOW() WHERE id = $1`,
      [id],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const detail = await this.getDetail(id, userId);
  if (!detail) throw new HttpError(404, 300, "Document not found");
  return detail;
},
```

Step by step:

1. `BEGIN` starts a transaction.
2. `SELECT … FOR UPDATE` loads the document **and locks its row**. A second transaction that wants the same row must wait here.
3. `assertEditable` compares the status and version.
4. `fn` makes the actual change. Each controller passes its own function.
5. The version increases and `COMMIT` makes everything visible at once.
6. Any error leads to `ROLLBACK`, so nothing is half saved.

**Why both a lock and a version?** They solve different problems. The version covers the minutes in which a person looks at the page. The lock covers the milliseconds between checking the version and saving. Without the lock, two requests could both read version 4, both decide "fine", and both save.

```mermaid
sequenceDiagram
    participant A as Request A (version 4)
    participant D as PostgreSQL
    participant B as Request B (version 4)
    A->>D: BEGIN, SELECT FOR UPDATE
    D-->>A: version 4, row locked
    B->>D: BEGIN, SELECT FOR UPDATE
    Note over B,D: B waits
    A->>D: save, version = 5, COMMIT
    D-->>B: row with version 5
    B->>D: 4 is not 5: ROLLBACK
    Note over B: 409 Conflict
```

When B gets the lock, PostgreSQL gives it the newest committed row. This is how its default isolation level, **Read Committed**, behaves with `FOR UPDATE`.

**We tested it:** of five and of six simultaneous saves with the same version, exactly one succeeded each time. The others got 409, and the version rose by one.

**Deadlock?** A deadlock needs two transactions that each hold what the other wants. Ours lock a single document row first, so they form a simple line.

## The pattern of every edit

[`server/src/controllers/reviewController.ts`](../../server/src/controllers/reviewController.ts)

```ts
export const updateRow = async (c: ReviewContext) => {
  const body = await parseBody(c.req.json());
  const version = parseVersion(body);
  const values = parseRow(body);
  const document = await editableDocument(c, version);

  const rowId = c.req.param("rowId");
  const records = await DocumentModel.getRecords(document.id);
  const row = records.find((record) => record.id === rowId);
  if (!row) throw rowNotFound();
  Object.assign(row, values);

  const saved = await validated(records, document);
  const detail = await DocumentModel.mutate(
    document.id,
    document.user_id,
    version,
    (client) => RecordModel.replaceAll(client, document.id, saved),
  );
  return c.json({ document: detail }, 200);
};
```

Read, ask the extractor, then write in `mutate`.

**Why is the extractor called before the transaction?** A slow or stuck service would keep the row locked and a pool connection busy. We check the version before the call (to fail early) and again inside `mutate` (to be correct).

**Why are all rows validated and saved for one edit?** Issues depend on other rows. If two rows have roll 1002 and one is corrected, the warning must disappear from **both**. A few hundred rows are cheap to replace, and the result is always consistent.

**Why does an invalid value get saved?** If someone types a roll that already exists, we save it and show the issue. The teacher may be about to fix the other row. Refusing would force an order of work on them. Wrong *formats* (not text, too long) are refused with 400.

**Is it safe that the extractor is asked with data read before the lock?** Yes. If anything changed in between, the version changed too, and `mutate` refuses.

## Adding and deleting rows

- A new row gets the id `manual-<uuid>`, the method `Manual`, empty raw readings and confidence 1.
- It is appended at the end. `position` keeps that order.

## Changing one mark from the course page

A double-click in the result sheet of a course edits a mark without opening the marksheet. That page knows the student and the marksheet, but not the row. So it calls `PUT /api/documents/:id/marks/:examRoll`, and the server finds the row:

[`server/src/controllers/reviewController.ts`](../../server/src/controllers/reviewController.ts)

```ts
// The sheet may use class rolls, so a new row must use them too.
const rolls = rollsOf(records, students);
const roll = [...rolls].find(([, exam]) => exam === examRoll)?.[0];
if (!roll) throw new HttpError(404, 357, "This student cannot be matched to this marksheet");

// When a roll occurs twice, the results show the last one.
let row = records.findLast((record) => record.roll === roll);
if (row) {
  Object.assign(row, { mark, reviewed: true });
} else {
  row = await manualRow(document.id, 1, { roll, mark, reviewed: true });
  records.push(row);
}
```

- `rollsOf` is the same function that the results use, so both always mean the same row.
- A student without a row gets a new one. That is how a forgotten 3rd mark is added.
- **An invalid mark is refused** with 422, unlike in the review. There the issue appears next to the original. Here nobody would see it, and the course would be blocked for no visible reason.
- Version, validation and `mutate` are the same as for every other edit.

## What a row is checked against

Nobody has to enter settings. They follow from the place of the marksheet:

[`server/src/controllers/reviewController.ts`](../../server/src/controllers/reviewController.ts)

```ts
const settingsOf = async (document: DocumentRow): Promise<ValidationSettings> => ({
  max_mark: document.max_mark,
  absent_codes: ABSENT_CODES,
  rosters: await CourseModel.getRosters(document.course_id),
});
```

The maximum mark comes from the slot. It is stored with the document when it is uploaded. The rolls come from the student list of the semester, so a misread roll is found even if it looks like a valid number.

## Replacing the student list

The list decides which rolls are valid. So `PUT /api/semesters/:id/students` validates **every** marksheet of the semester again and saves all of it in one transaction:

1. Read each ready marksheet with its version, and ask the extractor to validate its rows with the new rolls.
2. Begin a transaction and lock the marksheets.
3. Compare the versions. If one changed, or a new one arrived, answer 409 and save nothing.
4. Replace the students and rows, and increase each version. A review page that is open in another tab then gets a 409 at its next save.

It is the same idea as `mutate`, only for many documents at once.

## Re-extraction

If the wrong column was chosen, the user selects another or draws one. The file is **not** read again. The words and page images are already stored, so usually only the search for columns and rows is repeated.

| Scope | Meaning | What is replaced |
| :-- | :-- | :-- |
| `page` | Use this layout on this page | The rows of this page |
| `all` | Use these columns on every page | All rows |
| `auto` | Detect the columns again | All rows |

[`server/src/controllers/reviewController.ts`](../../server/src/controllers/reviewController.ts)

```ts
// inside DocumentModel.mutate
await RecordModel.updatePages(client, document.id, result.pages);
await RecordModel.replaceAll(client, document.id, result.records);
await RecordModel.saveWarnings(client, document.id, result.warnings);
```

Pages, rows and warnings belong together, so they are saved in the same transaction.

Manual rows on replaced pages are deleted too, so the client asks for confirmation first.

## Checking many rows quickly

Every OCR row must be confirmed, and a class has dozens. So confirming a row with `R` or `Enter` selects the next one. The teacher looks at the original, presses a key, and continues. If the row still has an issue, the selection stays.

## What the client does with a 409

It loads the newest version, shows it, and says that the change was not saved. The typed values stay in the row, next to what was saved meanwhile, so the user can compare and save again. We never merge automatically: only a person can decide which mark is right.
