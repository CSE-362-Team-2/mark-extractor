# 1. Overview and architecture

[Handbook](README.md) · Next: [Backend foundations](02-backend-foundations.md)

## The problem

The result of one semester combines dozens of marksheets: a tutorial sheet and two or three examiners for each theory course, two sheets for each lab, and a viva. Copying them by hand is slow, and a single skipped cell can shift every later mark to the wrong student. So the project has two goals, in this order:

1. **Never give a mark to the wrong student.** A missing value must stay missing in its own row.
2. **Save work.** Read and calculate as much as possible automatically, and ask a person about the rest.

The first goal explains many decisions: rows are found by position on the page, blank cells stay blank, rolls are compared with the student list, original readings are kept, and every OCR row needs a human check. The final workbook stays locked until nothing is open.

## The parts

```mermaid
flowchart LR
    B["Browser<br/>React app"] -->|HTTP| C["Caddy<br/>reverse proxy"]
    C -->|"everything else"| N["client<br/>nginx, static files"]
    C -->|"/api/*"| S["server<br/>Hono, TypeScript"]
    S -->|SQL| D[("db<br/>PostgreSQL")]
    S --> F[("uploads<br/>volume")]
    S -->|"internal HTTP"| E["extractor<br/>FastAPI, Python"]
```

| Part | Responsible for | Not responsible for |
| :-- | :-- | :-- |
| **client** | Showing data, collecting input | Security. Every rule is checked again on the server |
| **Caddy** | One public address, HTTPS in production, routing | Business logic |
| **server** | Accounts, permissions, database, files, jobs, calculating results, Excel files | Reading documents, validation of rows |
| **extractor** | Reading pages, finding columns, validating marks | Users, storage. It forgets everything after a request |
| **db** | Users, semesters, students, courses, marksheets, rows | Files. Those are on disk |

## Why this architecture

**Why a separate backend and frontend?** The browser cannot be trusted with passwords, permissions or SQL. The API is also usable by other clients, and our Postman tests use exactly that.

**Why two backend languages?** Our course structure uses Hono, TypeScript and PostgreSQL, and that covers everything a normal web backend does. Reading PDFs and scans needs PDFium, OpenCV and OCR models, which Python supports best. We kept one responsibility per service instead of forcing one language to do both.

**Is that microservices?** Partly. It is one main backend plus one helper service. We separated the only part with very different needs: heavy CPU work, large native libraries and its own runtime. Splitting users, semesters and results into more services would add network failures without a benefit at this size.

**Why is the extractor stateless?** Everything it needs arrives in the request and everything it produces goes back in the response. So there is one source of truth, PostgreSQL. The extractor can crash, restart or be replaced without losing data, and it never has to know who the user is.

**Why does the browser never call the extractor directly?** It has no login. The server checks who is asking and whether the document is theirs, then calls it over the private Docker network.

**Why PostgreSQL?** The data is relational: users own semesters, semesters have students and courses, courses have marksheets, and those have pages and rows. We need foreign keys, transactions and row locks. `JSONB` columns cover the few parts with a flexible shape. See [chapter 3](03-database.md).

## Folder structure

```
client/      React app: pages, components, context, api, styles
server/src/
  index.ts       starts the app and mounts the routes
  routes/        URL -> middleware -> controller
  controllers/   read and check the request, choose the response
  models/        every SQL query
  middleware/    login check, roles, rate limits, upload limit
  utils/         JWT, files, extractor client, job queue, results, workbook
  types/         TypeScript types
  config/        environment variables, database connection and tables
extractor/app/
  main.py        HTTP endpoints, threads, streaming
  service.py     what each endpoint does, without HTTP
  spreadsheet.py Excel and CSV files, student lists
  document.py    opening PDFs and images, PDF text
  preprocess.py  straightening and cleaning images
  ocr.py         the OCR engine
  extract.py     finding columns and rows, validation
```

## How the data fits together

```mermaid
flowchart TD
    U[Teacher] --> S["Semester<br/>batch 53, 3rd year 1st semester, 2025"]
    S --> L[Student list]
    S --> C1["CSE-301, theory"] & C2["CSE-304, lab"] & C3["CSE-300, viva"]
    C1 --> T[tutorial] & E1[examiner1] & E2[examiner2] & E3["examiner3, if needed"]
    C2 --> T2[tutorial] & F[final]
    C3 --> V[viva]
```

Each place for a marksheet is called a **slot**. It holds at most one file. Totals and the CGPA are not stored: they are calculated from the rows whenever they are shown, so they cannot be out of date.

## The life of a marksheet

```mermaid
sequenceDiagram
    actor T as Teacher
    participant S as server
    participant D as PostgreSQL
    participant X as extractor
    T->>S: POST /api/courses/:id/documents/tutorial (file)
    S->>S: check type, size, content
    S->>D: insert document, status "queued"
    S-->>T: 202 Accepted
    S->>X: POST /extract (file, maximum mark, student rolls)
    loop NDJSON lines
        X-->>S: progress, pages, result
        S->>D: update progress
    end
    S->>D: save pages and rows, status "ready", version 1
    T->>S: GET /api/documents/:id every 2 s
    S-->>T: rows, issues, layout
    T->>S: PATCH row (version 1)
    S->>X: POST /validate (all rows)
    S->>D: lock, compare version, save, version 2
    T->>S: GET /api/semesters/:id/results
    S-->>T: totals, CGPA, open points
    T->>S: GET /api/semesters/:id/export
    S-->>T: Excel workbook
```

Upload answers with **202 Accepted**, not 201, because the work is not finished yet. OCR of many pages can take far longer than a browser request should stay open.

## One request from start to finish

The request `PATCH /api/documents/:id/rows/p1-r3` with `{ "version": 4, "roll": "1003", "mark": "23" }`:

1. **Caddy** sees `/api/*` and forwards it to `server:5000`.
2. **Global middleware** adds security headers and logs the request.
3. **`documentsLimiter`** counts the request for this IP address.
4. **`authMiddleware`** verifies the JWT and stores the user in the context.
5. **`reviewRoutes`** matches the URL and calls `updateRow`.
6. **The controller** checks the body, then loads the document with `WHERE id = $1 AND user_id = $2`. Someone else's document gives 404.
7. It changes the row in memory and sends all rows to the extractor's `/validate`, because this edit may create or remove a duplicate elsewhere. The maximum mark and the student rolls go with them.
8. **The model** opens a transaction, locks the document, checks that the version is still 4, saves the rows, sets version 5 and commits.
9. The controller returns the updated document, and React redraws the page.

If you can explain these nine steps with the files open, you can answer most questions about the backend.

## Technology choices

| Choice | Why | Alternative and trade-off |
| :-- | :-- | :-- |
| Hono | Small, fast, typed, built on web-standard `Request` and `Response` | Express has more plugins but weaker types |
| TypeScript | Finds wrong shapes before running | Types disappear at runtime, so input is still checked by hand |
| Raw SQL with `pg` | We can see and explain every query | An ORM saves typing but hides the SQL |
| PostgreSQL | Relations, transactions, locks, JSONB | MongoDB would fit nested data, but we need relations and row locks |
| JWT | The server keeps no sessions | Cannot be revoked before it expires |
| FastAPI | Async, streaming, validation with Pydantic | Flask is simpler but not async by default |
| RapidOCR with ONNX | Runs offline on the CPU, returns boxes and confidence | Cloud OCR would send student data to a third party |
| React with Vite | Component model, fast builds | Server rendering is unnecessary behind a login |
| Motion | Animates elements that leave the page, which CSS alone cannot do | Adds to the download size |
| Docker Compose | Same setup on every machine, one command | Kubernetes is too much for one server |
