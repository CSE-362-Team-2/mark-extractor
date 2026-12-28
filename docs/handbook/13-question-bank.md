# 13. Question bank

[Handbook](README.md) · Previous: [Testing, Docker and deployment](12-testing-and-devops.md)

Short answers to say aloud. The links lead to the full explanation. If you do not know something, say so and show where you would look: that is better than guessing.

**Contents:** [General](#general) · [Backend](#backend) · [Database](#database) · [Security](#security) · [Uploads and jobs](#uploads-and-jobs) · [Concurrency](#concurrency) · [Extractor](#extractor) · [Export](#export) · [Frontend](#frontend) · [Testing and deployment](#testing-and-deployment) · [What if](#what-if) · [Weaknesses](#weaknesses) · [Live changes](#live-changes) · [Where is it](#where-is-it)

## General

**What does your project do?**
It reads students' rolls and marks from PDFs, scans and photos, helps a teacher check them, and exports Excel or CSV.

**Who is it for, and what is special about it?**
For teachers who retype marksheets. It does not just run OCR: it keeps each value with its student, shows the original beside it, and points out what needs checking.

**Does it replace the teacher's check?**
No. It reduces typing and directs attention. Every OCR row must be confirmed by a person.

**How is it structured?**
A React client, a Hono API in MVC style, PostgreSQL, and an internal Python service for reading documents. Caddy is the entrance and Docker Compose starts everything. [Chapter 1](01-overview.md)

**Why Python as well?**
The best libraries for PDF, image processing and OCR are there. Accounts, data and business logic are in TypeScript. [Chapter 1](01-overview.md#why-this-architecture)

**What was the hardest part?**
Choose one that you can explain, for example: keeping blank cells in their row, streaming from a worker thread, or preventing lost updates.

**How did you divide the work?**
Four parts, four pull requests: foundation, extraction and upload, review, export. We agreed on the tables and API shapes first. [Chapter 12](12-testing-and-devops.md#how-we-worked)

## Backend

**What happens between a request and its response?**
Caddy, middleware (headers, log, rate limit, login), route, controller, model, database, and back as JSON. [Nine steps](01-overview.md#one-request-from-start-to-finish)

**What is middleware?**
A function that runs around the handlers. It can stop a request or pass it on with `next()`.

**Why does the order of middleware matter?**
`authorize` needs the user that `authMiddleware` sets. The rate limiter comes first so that rejected requests cost little.

**What is the difference between a controller and a model?**
The controller handles HTTP. The model handles SQL.

**Why Hono and not Express?**
It is small, has good TypeScript support and uses the web-standard `Request` and `Response`.

**Node has one thread. How can it serve many users?**
Most time is spent waiting for the database or disk. While one request waits, others run. Heavy calculation is in the extractor.

**What does `await` do?**
It pauses this function until the promise is settled. The event loop continues with other work.

**Why validate input when you have TypeScript?**
Types exist only while compiling. A request can contain anything.

**Difference between 401 and 403?**
401: we do not know who you are. 403: we know, but you may not.

**PUT or PATCH?**
PUT replaces everything, like the export plan. PATCH changes parts, like the settings.

**How do you handle errors?**
Known problems throw `HttpError` with a status and code. One central handler makes the JSON. Unknown errors are logged and give a general 500. [Chapter 2](02-backend-foundations.md#errors)

**Why no ORM?**
We follow the course structure, and we can explain each query. The cost is more typing and manual types for results.

## Database

**Why PostgreSQL and not MongoDB?**
Users, documents, pages and rows are related. We need foreign keys, transactions and row locks. JSONB covers the flexible parts.

**Why are marks stored as text?**
They may be blank, `AB` or `12/15`, and a wrong OCR reading must be kept. Rolls would lose leading zeros. [Chapter 3](03-database.md#why-the-columns-look-like-this)

**Is your database normalised?**
Yes, up to third normal form, except for JSONB columns that are always used as a whole.

**What happens to the rows when a document is deleted?**
`ON DELETE CASCADE` deletes them. The server then removes the files.

**What is a transaction, and where do you use one?**
Several statements that succeed or fail together. We use one for every edit and when an extraction is saved.

**What is an index?**
A sorted structure for finding rows quickly. We added one for a user's documents by date. Primary keys have one automatically.

**What is a connection pool?**
A set of open connections that are reused, because opening one is slow.

**How do you prevent SQL injection?**
Values are sent separately as `$1`, `$2`. They never become part of the command.

**`INNER JOIN` or `LEFT JOIN`?**
An inner join returns only matches. A left join keeps all rows of the left table, so users without documents appear in the admin list.

**Where are the images?**
On disk, in a Docker volume. Only their data is in the database.

## Security

**How are passwords stored?**
As bcrypt hashes with a random salt and cost 10. We cannot read them.

**Hashing or encryption?**
Encryption can be reversed with a key. A hash cannot be reversed.

**How does a JWT work?**
The server signs the user's data with a secret. On each request it checks the signature. Nothing has to be stored. [Chapter 4](04-auth-and-security.md#json-web-tokens)

**Can a user change the role in the token?**
They can edit the text, but the signature no longer fits, so the server answers 401.

**Can someone register as an admin?**
No. The role in the request is ignored, and the model has no parameter for it. We tested this.

**What if someone enters another document's id in the URL?**
404. The query also requires the owner's id.

**Why 404 and not 403?**
403 would confirm that the document exists.

**How do you log someone out on the server?**
We cannot. The client deletes the token, and the token expires after 7 days. A token version in the database would solve it.

**What is CORS and why don't you use it?**
A browser rule about calling other origins. Our page and API have the same origin, so we do not have to allow anything.

**What about XSS and CSRF?**
React escapes text. The token is in a header that other websites cannot make the browser send.

**Is student data sent to the internet?**
Not for reading it. OCR runs on our server with models that are part of the image.

## Uploads and jobs

**Why does an upload return 202?**
The file was accepted, but reading it has not finished.

**How do you know that a file is really a PDF?**
We check the extension and the first bytes. The extractor then opens it.

**How does the progress reach the browser?**
The extractor streams lines to the server, the server saves the message, and the browser asks every 2 seconds.

**Why polling and not WebSockets?**
Simple, reliable and sufficient for short jobs. WebSockets would be better for constant updates to many users.

**What if two people upload at the same time?**
Both get an answer at once. The documents are read one after the other.

**How does cancelling work?**
The server closes the connection to the extractor. The extractor notices and stops before the next page. [Chapter 5](05-upload-and-jobs.md#cancelling)

**What happens if the server restarts during extraction?**
The document is marked as failed with a message to upload it again.

**Where is the password of a PDF stored?**
Nowhere. It is in memory until the job ends.

## Concurrency

**What if two tabs edit the same document?**
The first save wins. The second gets 409, sees the new state and can try again. [Chapter 6](06-review-and-concurrency.md)

**What is optimistic locking?**
Nobody is blocked while editing. When saving, a version number shows whether something changed.

**Why do you also need `FOR UPDATE`?**
Two requests could check the version at the same moment. The lock makes them go one after the other.

**What is a race condition?**
The result depends on which of two actions happens to finish first. Examples here: two saves, cancel against result, and old preview answers.

**Why not call the extractor inside the transaction?**
A slow service would hold the lock and a connection.

**Did you test it?**
Yes. Five and six simultaneous saves: exactly one succeeded each time.

## Extractor

**Explain the extraction in a few sentences.**
We get words with positions from the PDF or from OCR. We find the table lines, the roll column and the best marks column. Each row takes the words inside its own area. Then we validate. [Chapter 10](10-extractor-algorithm.md)

**What if a mark is blank?**
That row gets an empty mark and "Missing mark". Other rows are not affected, because we go by position.

**How do you find the right marks column?**
By a score from header words, the number and share of numbers, and position. The user can change it.

**What if there are no table lines?**
Words at the same height form a row, and columns are formed from groups of numbers.

**What if there is no header?**
The layout of the previous page is used. On the first page, we look for a group of numbers on the left.

**How does OCR work?**
One model finds text areas, one checks whether they are upside down, one reads the characters and gives a confidence.

**Did you train the AI?**
No. The OCR models are ready-made. Finding the table, assigning values and validating them is our own code.

**How accurate is it?**
On our generated samples, all 12 pairs were right, both as PDF and as a scan. We have not measured real photos, so we cannot give a percentage. That is why people check the rows.

**What about handwriting?**
Not supported.

**How do you straighten a crooked scan?**
The Hough transform finds the table lines, and we rotate by the median of their angles.

**Why FastAPI, and why only one worker?**
It supports async and streaming. PDFium is not thread-safe and OCR uses several cores, so one job runs at a time. [Chapter 8](08-extractor-service.md)

**What is backpressure?**
A fast producer waits for a slow receiver. Our queue has one place, so page images do not fill the memory.

**What is the GIL?**
Only one thread runs Python code at a time. Our heavy work is in native libraries that release it.

**Why NDJSON?**
Each line is complete JSON, so progress can be shown before the end.

**Why `Decimal`?**
Decimal fractions are exact. Binary floating point is not.

## Export

**How do you make sure the file matches the preview?**
Both come from the same function, and the download requires the saved version.

**How do leading zeros survive?**
Text columns are written as text cells.

**Why does a changed name not change the original?**
It is stored as an override. The reading from the page is kept and shown on the second sheet.

**What is formula injection?**
A cell such as `=…` that runs in the spreadsheet program. We write it as text, and with an apostrophe in CSV. [Chapter 7](07-export.md#formula-injection)

**Why does the CSV start with a BOM?**
So that Excel recognises UTF-8 and shows Bengali text correctly.

## Frontend

**Why React?**
The review screen has many parts that depend on the same data. React updates them when the state changes.

**State, props, context?**
State belongs to a component, props are passed down, and context is available to all components below it.

**What does `useEffect` do?**
It connects a component to something outside, such as a request or a timer, and cleans up afterwards.

**How are the coloured boxes placed on the image?**
Positions are fractions. An SVG with the same size as the image draws them.

**Why not load images directly with `<img src>`?**
It cannot send the login token. We use `fetch` and an object URL.

**What is debouncing?**
Waiting until typing pauses before a request is sent.

**How does the dark theme work?**
React sets `data-theme` on the `<html>` element and CSS does the rest. The choice is kept in `localStorage`. [Chapter 11](11-frontend.md#themes)

**Do the animations slow the app down?**
They stop when they are not visible, and the system setting "reduce motion" switches them off. The cost is a larger download: about 170 kB of compressed JavaScript.

**Which code did you take from others?**
Two small effects are adapted from Magic UI (MIT). They are listed with the libraries and fonts in `client/THIRD_PARTY_NOTICES.md` and `extractor/THIRD_PARTY_NOTICES.md`.

**Tell us about a bug you found.**
The first upload crashed the page, because an animation wrote to an element that React had already removed. [Chapter 11](11-frontend.md#animation)

## Testing and deployment

**How did you test?**
48 tests in the extractor, 313 checks through the API, linting, type checks, and the full workflow in a browser. [Chapter 12](12-testing-and-devops.md)

**What is the difference between unit and integration tests?**
A unit test checks one piece alone. Our API tests use the real server, database and extractor together.

**Image or container?**
The image is the package. The container is the running program.

**Container or virtual machine?**
A container shares the kernel of the host, so it is lighter.

**What does Docker Compose do?**
It describes all services, networks and volumes in one file and starts them together.

**What is a reverse proxy?**
A server in front of others. Ours forwards `/api` to Hono and everything else to nginx.

**What do CI and CD do?**
CI builds and tests every change. CD puts `main` or `release` on the server.

**Is it deployed?**
Say what is true on the day. The workflow exists and needs its secrets. We present the local version.

## What if

| What if… | Then |
| :-- | :-- |
| the extractor is down? | Uploads end in an error. Edits and exports give 503 and change nothing. Viewing still works |
| the database is down? | Requests fail with 500. At startup, the server exits and Docker restarts it |
| the extractor stops halfway? | The stream ends without a result, so the document is marked as failed |
| a file is damaged or locked? | The document gets a clear message |
| the user closes the tab during extraction? | It continues. The result is there at the next visit |
| the disk is full? | Saving fails, the upload is undone and the user gets an error |
| the token expires while working? | The next request gives 401 and the login page appears. An unsaved field is lost |
| a page has no table? | The page gets a warning, and the user can select columns or add rows |
| an image file is missing? | 404 with the message that the stored file is missing |
| there are 1000 users? | See below |

**How would you scale it?**
In this order: several extractor containers with a shared job queue, file storage that all servers can reach (S3), rate limits in Redis, pagination, and then several API servers behind Caddy. The JWT login already works with several servers, because nothing is stored in memory for it.

## Weaknesses

Naming limits openly shows that you understand the system.

| Weakness | Improvement |
| :-- | :-- |
| The job queue is in memory | A jobs table or Redis |
| Tokens cannot be revoked | Short tokens with refresh, or a token version |
| The token is in `localStorage` | `HttpOnly` cookie and CSRF protection |
| No password reset or email check | An email service |
| No migrations | A migration tool |
| No pagination | `LIMIT` with a cursor |
| Column search uses fixed weights | Tune with labelled examples |
| No accuracy for real photos | A test set with permission, or realistic artificial photos |
| No automated browser tests | Playwright |
| No history of who changed what | An audit table |

## Live changes

A teacher may ask for a small change. Practise these. After a change, rebuild with `docker compose up -d --build server` (or `extractor`, `client`).

**1. Sessions should last one hour.** In `.env`, then run `docker compose up -d server`:

```
JWT_EXPIRES_IN=1h
```

**2. Allow 100 pages.** In `extractor/app/service.py`, change `MAX_PAGES`. The text in `UploadDialog.jsx` mentions the limit too.

**3. Recognise "viva" as a marks column.** Add it to `HEADER_WEIGHTS` in `extractor/app/extract.py`:

```python
("viva", 3.0),
```

**4. Warn about marks with more than two decimals.** In `validate`, inside the last `else` branch:

```python
if value.as_tuple().exponent < -2:
    row.issues.append("Mark has more than two decimals")
```

Nothing else has to change. The server stores issues as they come, and the client shows them. This is the benefit of having the rules in one place.

**5. Add an endpoint with the average mark.** First the controller, at the end of `reviewController.ts`:

```ts
// GET /api/documents/:id/average
export const getAverage = async (c: ReviewContext) => {
  const id = c.req.param("id") ?? "";
  const document = await DocumentModel.findOwned(id, c.get("user").id);
  if (!document) throw new HttpError(404, 300, "Document not found");
  const records = await DocumentModel.getRecords(id);
  const marks = records
    .filter(({ mark }) => mark !== "")
    .map(({ mark }) => Number(mark))
    .filter(Number.isFinite);
  const total = marks.reduce((sum, mark) => sum + mark, 0);
  return c.json({ count: marks.length, average: marks.length ? total / marks.length : null });
};
```

Then import it in `reviewRoutes.ts` and add the route:

```ts
reviewRoutes.get("/:id/average", getAverage);
```

Points to mention: it needs no login code, because the middleware already covers `/api/documents/*`. The ownership check is still necessary. And `Number("")` is 0, so blank marks must be removed first or they would lower the average.

**6. Add a column to a table.** Edit `config/db.ts` for new installations. An existing database needs an `ALTER TABLE … ADD COLUMN …`, or `docker compose down -v` if the data may be deleted.

## Where is it

| Question | File and function |
| :-- | :-- |
| Login | `controllers/authController.ts`, `login` |
| Token check | `middleware/authMiddleware.ts` |
| Table definitions | `config/db.ts` |
| Ownership check | `models/documentModel.ts`, `findOwned` |
| Transaction, lock, version | `models/documentModel.ts`, `mutate` |
| File type check | `utils/uploadFile.ts` |
| Job queue | `utils/extractionQueue.ts` |
| Reading the stream | `utils/extractorClient.ts`, `extract` |
| Excel and CSV | `utils/spreadsheet.ts` |
| Streaming, cancelling | `extractor/app/main.py`, `extraction_lines` |
| PDF text | `extractor/app/document.py`, `pdf_words` |
| Straightening | `extractor/app/preprocess.py`, `estimate_skew` |
| Table lines | `extractor/app/extract.py`, `detect_grid` |
| Choice of the marks column | `extractor/app/extract.py`, `_candidate_columns` |
| Building rows | `extractor/app/extract.py`, `extract_page` |
| Validation rules | `extractor/app/extract.py`, `validate` |
| Extra columns | `extractor/app/columns.py`, `discover_columns` |
| Requests from the browser | `client/src/api/client.js` |
| Light and dark theme | `client/src/context/ThemeProvider.jsx`, `client/src/styles/theme/` |
| Quick find | `client/src/components/CommandPalette.jsx` |
| Animations | `client/src/components/fx/` |

Paths without a folder in front are in `server/src/`.
