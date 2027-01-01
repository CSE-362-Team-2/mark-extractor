# 5. Upload and extraction jobs

[Handbook](README.md) · Previous: [Authentication and security](04-auth-and-security.md) · Next: [Review and concurrency](06-review-and-concurrency.md)

## Uploading a file

A marksheet is uploaded to a **slot** of a course: `POST /api/courses/:id/documents/tutorial`. The slot already says what the maximum mark is, so the user does not have to enter it.

Files are sent as `multipart/form-data`, because JSON cannot carry binary data efficiently. The body is split into parts by a boundary, one per field.

The checks run from cheap to expensive:

| Check | Where | Error |
| :-- | :-- | :-- |
| Request larger than 51 MB | `uploadLimit`, while the body is arriving | 413 |
| The course exists, is ours and has this slot | Controller | 404 |
| A file was sent | `readUpload` | 400 |
| Known extension | `fileTypeOf` | 415 |
| At most 50 MB, not empty | `readUpload` | 413, 400 |
| The content matches the extension | Magic bytes | 415 |
| The slot is free, or `replace` was sent | `DocumentModel.create` | 409 |
| Damaged, locked, more than 50 pages | Extractor, later | Status `error` |

The extra 1 MB in the first check leaves room for the multipart framing around a 50 MB file.

**Magic bytes** are the fixed first bytes of a file format. A renamed `virus.exe` does not start with `%PDF-`:

[`server/src/utils/uploadFile.ts`](../../server/src/utils/uploadFile.ts)

```ts
const FILE_TYPES: Record<string, FileType> = {
  ".pdf": {
    mime_type: "application/pdf",
    // Readers accept a header anywhere in the first 1024 bytes.
    matches: (data) => data.subarray(0, 1024).includes("%PDF-"),
  },
  // An .xlsx file is a ZIP archive.
  ".xlsx": {
    mime_type:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    matches: startsWith("PK\x03\x04"),
  },
  ".csv": {
    mime_type: "text/csv",
    matches: (data) => !data.includes(0),
  },
  ".png": {
    mime_type: "image/png",
    matches: startsWith("\x89PNG\r\n\x1a\n"),
  },
  ".jpg": jpeg,
  ".jpeg": jpeg,
  ".tif": tiff,
  ".tiff": tiff,
  ".bmp": { mime_type: "image/bmp", matches: startsWith("BM") },
  ".webp": {
    mime_type: "image/webp",
    matches: (data) =>
      startsWith("RIFF")(data) &&
      data.subarray(8, 12).toString("latin1") === "WEBP",
  },
};
```

An `.xlsx` file is a ZIP archive, so it starts with `PK`. A CSV file has no fixed first bytes. So we only refuse files that contain a zero byte, which text never does.

The browser also sends a MIME type, but the client controls it, so we ignore it and decide ourselves.

**Filenames** are cleaned before they are stored. Folder parts are removed and unusual characters become `_`. Letters of every script are kept with `\p{L}\p{M}\p{N}`, so Bengali names stay readable:

[`server/src/utils/uploadFile.ts`](../../server/src/utils/uploadFile.ts)

```ts
export const sanitizeFilename = (filename: string): string => {
  const base = filename.normalize("NFC").split(/[\\/]/).at(-1) ?? "";
  const extension = path.extname(base);
  const stem = [...path.basename(base, extension)]
    .slice(0, 100)
    .join("")
    .replace(/[^\p{L}\p{M}\p{N}_ .()-]/gu, "_")
    .replace(/^[. ]+|[. ]+$/g, "");
  return (stem || "marksheet") + extension.toLowerCase();
};
```

## Files on disk

```
uploads/
  13f3ac66-bb80-40a9-8270-7ef20462aec2/
    source.pdf
    pages/1.png
    pages/2.png
```

[`server/src/utils/storage.ts`](../../server/src/utils/storage.ts)

```ts
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// The only place that builds paths, so nothing can escape UPLOAD_DIR.
const documentDir = (documentId: string): string => {
  if (!UUID.test(documentId)) throw new Error("Invalid document id");
  return path.join(env.uploadDir, documentId);
};

const sourcePath = (documentId: string, filename: string): string =>
  path.join(
    documentDir(documentId),
    `source${path.extname(filename).toLowerCase()}`,
  );

const pagePath = (documentId: string, page: number): string => {
  if (!Number.isInteger(page) || page < 1) throw new Error("Invalid page");
  return path.join(documentDir(documentId), "pages", `${page}.png`);
};
```

Only this file builds paths. The user's filename contributes nothing but its extension, so `../` tricks have nothing to work with.

**Why not store files in PostgreSQL?** Large files make backups and queries heavy. The disk is made for this. In Docker, `uploads` is a named volume, so the files survive a new container. With several servers, object storage such as S3 would replace it.

**Keeping disk and database in step.** They cannot share a transaction, so the order matters:

[`server/src/controllers/documentController.ts`](../../server/src/controllers/documentController.ts)

```ts
const id = randomUUID();
let replaced: string | null;
try {
  await storage.saveSource(id, filename, data);
  replaced = await DocumentModel.create(
    {
      id,
      user_id: userId,
      course_id: course.id,
      slot: slot.id,
      filename,
      mime_type,
      force_ocr: body?.force_ocr === "true",
      max_mark: slot.max_mark,
    },
    body?.replace === "true",
  );
} catch (error) {
  await storage.deleteDocument(id);
  throw error;
}
if (replaced) await storage.deleteDocument(replaced);
const document = await detail(c, id);
extractionQueue.add(id, typeof body?.password === "string" ? body.password : "");
return c.json({ document }, 202);
```

- **Upload:** file first, then the row. If the insert fails, the file is removed. There is never a document without its file.
- **Replace:** the old row is deleted and the new one inserted in one transaction. Only then are the old files deleted.
- **Delete:** row first, then the file. If the server crashes in between, an unused folder remains. That wastes space but breaks nothing.

**Two uploads to the same slot at once?** `create` locks the course row first, so the second upload waits. It then finds the slot occupied and answers 409, unless the user chose to replace. The constraint `UNIQUE (course_id, slot)` would stop it even if our code were wrong.

Replacing deletes corrections that a person made. That is why the server asks for an explicit `replace`, and the dialog warns first.

## Why a job queue

Extraction takes from a fraction of a second to minutes. If the upload request waited, the browser or a proxy could time out, and closing the tab would lose the work. So the upload only registers a job and returns 202.

```mermaid
stateDiagram-v2
    [*] --> queued: upload
    queued --> processing: its turn
    queued --> cancelled: cancel
    processing --> ready: result saved
    processing --> error: unreadable, extractor down
    processing --> cancelling: cancel
    cancelling --> cancelled: request closed
    queued --> error: server restarted
    processing --> error: server restarted
    cancelling --> error: server restarted
```

The queue is a plain array and one variable:

[`server/src/utils/extractionQueue.ts`](../../server/src/utils/extractionQueue.ts)

```ts
const runNext = async (): Promise<void> => {
  if (running) return;
  running = waiting.shift() ?? null;
  if (!running) return;
  try {
    await extract(running);
  } catch (error) {
    console.error("Extraction job error:", error);
  } finally {
    running = null;
    void runNext();
  }
};

// In-process and one at a time: the extractor also runs one job at a time.
export const extractionQueue = {
  add(id: string, password: string): void {
    waiting.push({ id, password, controller: new AbortController() });
    void runNext();
  },

  // Call after the document's status has been changed in the database.
  cancel(id: string): void {
    const index = waiting.findIndex((job) => job.id === id);
    if (index >= 0) waiting.splice(index, 1);
    if (running?.id === id) running.controller.abort();
  },
};
```

**How it works.** `add` pushes a job and calls `runNext`. If a job is running, `runNext` returns at once. When a job ends, `finally` clears `running` and starts the next, even if the job failed.

**Can two jobs start at once?** No. Node runs JavaScript on one thread, and there is no `await` between checking `running` and setting it. So nothing can happen in between.

**Why one at a time?** The extractor has one worker, because OCR already uses several CPU cores. More parallel jobs would only compete.

**What does `void runNext()` mean?** "Start this, and I am intentionally not waiting for it."

## Running a job

[`server/src/utils/extractionQueue.ts`](../../server/src/utils/extractionQueue.ts)

```ts
const extract = async (job: Job): Promise<void> => {
  // Null when it was cancelled while waiting.
  const document = await DocumentModel.startExtraction(job.id);
  if (!document) return;

  const { signal } = job.controller;
  try {
    const events = extractorClient.extract(
      {
        data: await storage.readSource(job.id, document.filename),
        filename: document.filename,
        mime_type: document.mime_type,
      },
      {
        settings: {
          max_mark: document.max_mark,
          absent_codes: ABSENT_CODES,
          rosters: await CourseModel.getRosters(document.course_id),
        },
        force_ocr: document.force_ocr,
        password: job.password,
        signal,
      },
    );
    const pages: (PageData & DocumentPage)[] = [];
    for await (const event of events) {
      if (event.type === "progress") {
        await DocumentModel.setProgress(job.id, event.message);
      } else if (event.type === "page") {
        const { type, image_png_base64, ...page } = event;
        const image = Buffer.from(image_png_base64, "base64");
        await storage.savePage(job.id, page.number, image);
        pages.push(page);
      } else if (event.type === "error") {
        throw new ExtractorError(422, event.message);
      } else {
        const saved = await DocumentModel.completeExtraction(
          job.id,
          pages,
          event.records,
          event.warnings,
        );
        // Not saved: a cancel request arrived just before the result.
        if (!saved) await DocumentModel.markCancelled(job.id);
        return;
      }
    }
    throw new ExtractorError(
      503,
      "The extraction service stopped before finishing. Please upload this file again.",
    );
  } catch (error) {
    if (signal.aborted) {
      await DocumentModel.markCancelled(job.id);
    } else if (error instanceof ExtractorError) {
      await DocumentModel.markFailed(job.id, error.message);
    } else {
      console.error("Extraction error:", error);
      await DocumentModel.markFailed(
        job.id,
        "Extraction failed. Please upload this file again.",
      );
    }
  }
};
```

Read it as a story:

1. `startExtraction` changes `queued` to `processing`. If the user cancelled first, no row matches and the job ends.
2. The file is sent to the extractor together with the settings: the maximum mark of the slot, the codes for absent, and the rolls of the semester. Events are handled as they arrive.
3. `progress` updates the text the user sees. `page` saves an image. The result saves everything in one transaction.
4. If the stream ends without a result, the extractor died. That counts as an error, not as success.
5. The three failures are kept apart: cancelled, a message meant for the user, and an unexpected bug.

## Reading a stream

The extractor answers in **NDJSON**: one JSON object per line. A normal JSON response could only be read when it is complete, so we could not show progress.

[`server/src/utils/extractorClient.ts`](../../server/src/utils/extractorClient.ts)

```ts
// A line can span chunks, and page lines carry a whole image: collect the
// pieces and join once instead of growing one string repeatedly.
const decoder = new TextDecoder();
let pending: string[] = [];
try {
  for await (const chunk of res.body) {
    const lines = decoder.decode(chunk, { stream: true }).split("\n");
    pending.push(lines[0] ?? "");
    for (const next of lines.slice(1)) {
      const line = pending.join("");
      pending = [next];
      if (line.trim()) yield JSON.parse(line) as ExtractEvent;
    }
  }
} catch (error) {
  if (options.signal?.aborted || error instanceof SyntaxError) throw error;
  console.error("Extractor stream failed:", error);
  throw new ExtractorError(503, UNAVAILABLE);
}
const last = pending.join("") + decoder.decode();
if (last.trim()) yield JSON.parse(last) as ExtractEvent;
```

The network delivers **chunks**, not lines. A chunk may contain half a line or several.

- The unfinished end is kept in `pending` until its newline arrives.
- `TextDecoder` with `stream: true` handles a character whose bytes are split between two chunks. `…` and Bengali letters take three bytes each.
- Page lines contain a whole image. Collecting the pieces and joining them once avoids copying a growing string again and again.

`async *extract` is an **async generator**. `yield` hands over one event and pauses until the caller asks for the next. The caller simply writes `for await (const event of events)`.

## Cancelling

A cancel has to travel through three programs:

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as server
    participant D as PostgreSQL
    participant X as extractor
    B->>S: POST /cancel
    S->>D: processing -> cancelling
    S->>S: controller.abort()
    S--xX: connection closes
    X->>X: notices, sets the cancel event
    X->>X: stops at the next check
    S->>D: cancelling -> cancelled
```

`AbortController` is the standard way to stop a `fetch`. The extractor needs no "cancel" endpoint: a closed connection is the signal.

**What if the cancel and the result arrive together?** Each step checks the status inside its `UPDATE`:

[`server/src/models/documentModel.ts`](../../server/src/models/documentModel.ts)

```ts
async requestCancel(id: string): Promise<boolean> {
  const query = `
    UPDATE documents
    SET status = CASE status WHEN 'queued' THEN 'cancelled' ELSE 'cancelling' END,
        progress = CASE status WHEN 'queued' THEN 'Extraction cancelled.'
                               ELSE 'Cancelling extraction…' END,
        updated_at = NOW()
    WHERE id = $1 AND status IN ('queued', 'processing', 'cancelling')
  `;
  const res = await pool.query(query, [id]);
  return res.rowCount === 1;
},
```

PostgreSQL locks a row while updating it, so one of the two goes first:

- **Cancel first:** the status is `cancelling`. `completeExtraction` requires `processing`, matches nothing, and saves nothing.
- **Result first:** the status is `ready`. The cancel matches nothing and answers 409, "no longer running".

This is called **compare-and-set**. Reading the status first and updating it later would leave a gap for the other request.

## Passwords for PDFs

The password is kept only in the job object in memory and is passed on to the extractor. It is not in the database and not in any log. This is also why an interrupted job cannot simply resume after a restart: the password would be gone.

## Limits we know about

- The queue is in memory. A restart ends unfinished jobs, and the user must upload again. A persistent queue (a jobs table, or Redis with BullMQ) would survive.
- One large document makes everyone wait. More extractor instances and workers would help.
- The whole file is held in memory while it is checked, up to 50 MB per upload.
- The browser asks every 2 seconds (**polling**). Server-Sent Events or WebSockets would be more immediate, but polling is simple, survives reconnects and is enough for jobs of a few seconds.
