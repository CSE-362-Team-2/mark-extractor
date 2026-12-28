# 3. Database

[Handbook](README.md) · Previous: [Backend foundations](02-backend-foundations.md) · Next: [Authentication and security](04-auth-and-security.md)

## The tables

```mermaid
erDiagram
    users ||--o{ documents : owns
    documents ||--o{ document_pages : has
    documents ||--o{ records : has
    users {
        serial id PK
        varchar email UK
        varchar password "bcrypt hash"
        varchar role "user or admin"
    }
    documents {
        uuid id PK
        int user_id FK
        varchar status
        int version
        jsonb export_columns
        jsonb export_overrides
    }
    document_pages {
        uuid document_id PK
        int number PK
        jsonb layout
        jsonb words
    }
    records {
        uuid document_id PK
        text id PK
        int position
        text roll
        text mark
        text raw_mark
        jsonb issues
    }
```

They are created in [`server/src/config/db.ts`](../../server/src/config/db.ts) with `CREATE TABLE IF NOT EXISTS` when the server starts.

[`server/src/config/db.ts`](../../server/src/config/db.ts)

```ts
const recordsQuery = `
  CREATE TABLE IF NOT EXISTS records (
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    position INTEGER NOT NULL,
    page INTEGER NOT NULL,
    roll TEXT NOT NULL DEFAULT '',
    mark TEXT NOT NULL DEFAULT '',
    raw_roll TEXT NOT NULL DEFAULT '',
    raw_mark TEXT NOT NULL DEFAULT '',
    box JSONB NOT NULL,
    method VARCHAR(50) NOT NULL,
    confidence DOUBLE PRECISION NOT NULL DEFAULT 1,
    max_mark DOUBLE PRECISION,
    reviewed BOOLEAN NOT NULL DEFAULT FALSE,
    issues JSONB NOT NULL DEFAULT '[]',
    PRIMARY KEY (document_id, id)
  );
`;
```

## Why the columns look like this

**Rolls and marks are `TEXT`, not numbers.** A roll `007` would become 7. A mark can be blank, `AB` for absent, or `12/15`. And if OCR reads `1O`, we must keep and show that reading, not reject it.

**Raw and corrected values are separate.** `raw_roll` and `raw_mark` never change during editing, so there is always a trace of what the page said.

**Composite primary keys.** A row id such as `p1-r3` (page 1, row 3) is unique only within its document, so the key is `(document_id, id)`.

**`position`.** SQL tables have no order. This column stores it, and queries use `ORDER BY position`.

**UUIDs for documents, integers for users.** Document ids appear in URLs. A random UUID cannot be guessed by counting. It is only an extra layer, since every query also checks the owner.

**`TIMESTAMPTZ`** stores an exact moment, so the browser can show it in the user's own time zone.

## Keys, constraints and normalisation

- A **primary key** identifies a row. A **foreign key** guarantees that the referenced row exists.
- `ON DELETE CASCADE`: deleting a document deletes its pages and rows. The database does it, so we cannot forget one.
- `UNIQUE` on `email` holds even when two registrations arrive at the same moment. Checking first with `SELECT` would leave a gap between the check and the insert.
- `CHECK` allows only known roles and statuses, even if our code has a bug.

**Normalisation** avoids storing the same fact twice. The email is stored once in `users`, not in each document. Counts such as `row_count` are calculated in the query instead of being stored, so they cannot become wrong.

The structure is in third normal form except for the JSONB columns, which are a deliberate choice.

## Why JSONB

| Column | Content |
| :-- | :-- |
| `words` | Every word on a page with its position |
| `layout`, `mark_candidates` | Column positions |
| `issues`, `warnings`, `notes` | Short lists of text |
| `export_columns`, `export_overrides` | The saved spreadsheet design |

These are always read and written as a whole. We never search for "all words with x > 0.5" across documents. A `words` table would hold thousands of rows per document without helping any query.

Data that we do count, sort or edit (rolls, marks, status) has real columns.

**A trap:** the `pg` library turns a JavaScript array into a PostgreSQL array, not into JSON. That is why every JSONB value is passed through `JSON.stringify`.

## Parameterised queries and SQL injection

```ts
// Dangerous: the input becomes part of the command.
pool.query(`SELECT * FROM users WHERE email = '${email}'`);

// What we do: the input travels separately and is only ever a value.
pool.query(`SELECT * FROM users WHERE email = $1`, [email]);
```

With the first version, the input `' OR '1'='1` would change the meaning of the query. With `$1` it is just an email address that does not exist. Every value in this project is passed as a parameter.

## Important queries

**Find a document only if the user owns it:**

[`server/src/models/documentModel.ts`](../../server/src/models/documentModel.ts)

```ts
async findOwned(id: string, userId: number): Promise<DocumentRow | null> {
  if (!UUID.test(id)) return null;
  const query = `SELECT * FROM documents WHERE id = $1 AND user_id = $2`;
  const res = await pool.query(query, [id, userId]);
  return res.rows[0] || null;
},
```

One query answers both "does it exist?" and "is it yours?". The UUID check comes first because PostgreSQL would raise an error for a malformed one, and that should be 404, not 500.

**The library, with counts:**

[`server/src/models/documentModel.ts`](../../server/src/models/documentModel.ts)

```ts
async findSummaries(userId: number): Promise<DocumentSummary[]> {
  const query = `
    SELECT d.id, d.filename, d.status, d.progress, d.error, d.version,
           (SELECT COUNT(*)::int FROM document_pages p
            WHERE p.document_id = d.id) AS page_count,
           (SELECT COUNT(*)::int FROM records r
            WHERE r.document_id = d.id) AS row_count,
           (SELECT COUNT(*)::int FROM records r
            WHERE r.document_id = d.id
              AND jsonb_array_length(r.issues) > 0) AS review_count,
           d.created_at, d.updated_at
    FROM documents d
    WHERE d.user_id = $1
    ORDER BY d.created_at DESC
  `;
  const res = await pool.query(query, [userId]);
  return res.rows;
},
```

The three subqueries count without joining. Joining both pages and records at once would multiply them: 2 pages × 12 rows gives 24 combinations, so both counts would be wrong.

**The admin list uses a join:**

[`server/src/models/userModel.ts`](../../server/src/models/userModel.ts)

```ts
async findAll(): Promise<UserWithDocumentCount[]> {
  const query = `
    SELECT u.id, u.name, u.email, u.role, u.created_at, u.updated_at,
           COUNT(d.id)::int AS document_count
    FROM users u
    LEFT JOIN documents d ON d.user_id = u.id
    GROUP BY u.id
    ORDER BY u.created_at DESC
  `;
  const res = await pool.query(query);
  return res.rows;
},
```

`LEFT JOIN` keeps users without documents. `COUNT(d.id)` ignores the NULL that such users get, so they correctly show 0. An inner join would hide them.

**Insert many rows in one statement:**

[`server/src/models/documentModel.ts`](../../server/src/models/documentModel.ts)

```ts
async insertRecords(
  client: PoolClient,
  id: string,
  records: MarkRecord[],
): Promise<void> {
  const query = `
    INSERT INTO records
      (document_id, id, position, page, roll, mark, raw_roll, raw_mark, box,
       method, confidence, max_mark, reviewed, issues)
    SELECT $1, id, position, page, roll, mark, raw_roll, raw_mark, box,
           method, confidence, max_mark, reviewed, issues
    FROM jsonb_to_recordset($2::jsonb) AS record(
      id text, position int, page int, roll text, mark text,
      raw_roll text, raw_mark text, box jsonb, method text,
      confidence double precision, max_mark double precision,
      reviewed boolean, issues jsonb)
  `;
  const rows = records.map((record, position) => ({ ...record, position }));
  await client.query(query, [id, JSON.stringify(rows)]);
},
```

`jsonb_to_recordset` turns a JSON array into a table. Three hundred students need one round trip instead of three hundred.

## Transactions

A transaction makes several statements act as one: all or nothing. The guarantees are called **ACID**.

| Letter | Meaning | Here |
| :-- | :-- | :-- |
| Atomicity | All or nothing | Rows, overrides and the new version are saved together |
| Consistency | Constraints always hold | No row without a document |
| Isolation | Transactions do not see each other's unfinished work | See [chapter 6](06-review-and-concurrency.md) |
| Durability | A commit survives a crash | PostgreSQL writes its log to disk first |

Saving a finished extraction:

[`server/src/models/documentModel.ts`](../../server/src/models/documentModel.ts)

```ts
async completeExtraction(
  id: string,
  pages: (PageData & DocumentPage)[],
  records: MarkRecord[],
  warnings: string[],
): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const res = await client.query(
      `UPDATE documents
       SET status = 'ready', progress = 'Extraction complete. Review your results.',
           version = 1, warnings = $2, updated_at = NOW()
       WHERE id = $1 AND status = 'processing'`,
      [id, JSON.stringify(warnings)],
    );
    if (res.rowCount === 1) {
      await this.insertPages(client, id, pages);
      await this.insertRecords(client, id, records);
    }
    await client.query("COMMIT");
    return res.rowCount === 1;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
},
```

- A transaction belongs to **one connection**, so we take a client from the pool instead of using `pool.query`, which could use a different connection each time.
- `finally` always gives the client back. Without it, ten failures would use up all ten connections of the default pool and the server would hang.
- `WHERE … AND status = 'processing'` means that a document cancelled in the meantime is not overwritten.

**What is a connection pool?** Opening a database connection is slow. The pool keeps some open and lends them out.

## Indexes

An index is a sorted structure (a B-tree) that finds rows without reading the whole table. It makes reads faster and writes slightly slower.

| Index | Helps |
| :-- | :-- |
| Primary keys, `UNIQUE (email)` | Created automatically. Lookup by id, login |
| `documents (user_id, created_at DESC)` | The library: this user's documents, newest first, already in order |

The primary key `(document_id, id)` also serves "all rows of this document", because `document_id` is its first column.

## Limits we know about

- **No migrations.** `CREATE TABLE IF NOT EXISTS` does not change an existing table. Adding a column later needs an `ALTER TABLE`, ideally through a migration tool.
- **No pagination.** The library returns all documents of a user. That is fine for dozens, not for thousands.
- **Files are not in the transaction.** The disk and the database cannot commit together. [Chapter 5](05-upload-and-jobs.md#files-on-disk) explains the order we chose.

## Look inside

```bash
docker compose exec db psql -U postgres -d markextractor_dev
```

```sql
\dt                                   -- list the tables
\d records                            -- describe one
SELECT filename, status, version FROM documents;
SELECT roll, mark, raw_mark, issues FROM records WHERE issues <> '[]' LIMIT 5;
EXPLAIN SELECT * FROM documents WHERE user_id = 1 ORDER BY created_at DESC;
```

With only a few rows, `EXPLAIN` may show a sequential scan. That is correct: reading a tiny table is cheaper than using an index.
