# Result Desk handbook

Everything we need to explain this project: the theory, the real code, and the reasons behind it. The backend and the extractor get the most space.

| # | Chapter | What you can answer after it |
| :-- | :-- | :-- |
| 1 | [Overview and architecture](01-overview.md) | What is it? Why these parts? What happens after one click? |
| 2 | [Backend foundations](02-backend-foundations.md) | Hono, Node, TypeScript, MVC, middleware, configuration, errors |
| 3 | [Database](03-database.md) | Semesters, students, courses, keys, JSONB, SQL, transactions, indexes |
| 4 | [Authentication and security](04-auth-and-security.md) | JWT, bcrypt, roles, rate limits, attacks and defences |
| 5 | [Upload and extraction jobs](05-upload-and-jobs.md) | File checks, storage, the queue, streaming, cancelling |
| 6 | [Review and concurrency](06-review-and-concurrency.md) | Editing rows, versions, locks, 409, re-extraction |
| 7 | [Results and workbook](07-results.md) | 3rd examiner, totals, CGPA, open points, Excel formulas, templates |
| 8 | [Extractor: the service](08-extractor-service.md) | FastAPI, threads, NDJSON, backpressure, cancellation |
| 9 | [Extractor: reading a page](09-extractor-reading.md) | Spreadsheets, PDF text, image cleanup, OCR |
| 10 | [Extractor: finding rolls and marks](10-extractor-algorithm.md) | Student list, column scoring, rows, handwriting, validation, a worked example |
| 11 | [Frontend](11-frontend.md) | React structure, state, themes, animation, authenticated images, conflicts |
| 12 | [Testing, Docker and deployment](12-testing-and-devops.md) | Unit tests, Newman, pytest, Compose, Caddy, CI/CD |
| 13 | [Question bank](13-question-bank.md) | Likely questions with short answers, limitations, live changes |

Endpoint details (every field and error code) are in the API reference: [auth](../../server/docs/auth.md), [semesters](../../server/docs/semesters.md), [courses](../../server/docs/courses.md), [documents](../../server/docs/documents.md), [review](../../server/docs/review.md), [extractor](../../extractor/README.md#api).

## How to study

Everyone should know chapters 1, 2, 3, 6 and 13, because any of us can be asked about the whole project. Then learn your own part well enough to explain it with the file open.

| Member | Part | Own chapters | Files to have open |
| :-- | :-- | :-- | :-- |
| Anindya | Foundation, auth, Docker, CI/CD | 2, 3, 4, 12 | `index.ts`, `db.ts`, `authController.ts`, `docker-compose.yml` |
| Maruf | Extractor, upload, jobs | 5, 8, 9, 10 | `documentController.ts`, `extractionQueue.ts`, `main.py`, `extract.py` |
| Twaha | Review workspace | 6, 10 (validation) | `reviewController.ts`, `documentModel.ts` (`mutate`), `recordModel.ts` |
| Dipta | Results and workbook | 7 | `results.ts`, `marks.ts`, `workbook.ts`, `semesterController.ts` |

Maruf and Dipta also made the later interface update (themes, animation, quick find), explained in [chapter 11](11-frontend.md#themes). The change from single documents to semesters, courses and results came last. It touches every part, so read the chapters again even if you know your old code.

A good way to practise: pick a question from chapter 13, answer it aloud, then find the line of code that proves it.

## The project in one minute

> At the end of a semester, a teacher has a pile of marksheets: tutorials, two or three examiners per theory course, labs and a viva. Result Desk turns them into the result workbook. You create a semester with its student list, add the courses, and upload each sheet as Excel, PDF, scan or photo. It reads each student's roll and mark and flags anything doubtful. You check those rows beside the original, and it works out who needs a 3rd examiner, every total and the CGPA.
>
> The browser runs a React app. It talks only to our Hono API, which handles accounts, permissions, the PostgreSQL database, the files and the calculation of results. Reading the documents is done by a separate Python service, because the PDF, image and OCR libraries we need are strongest there. That service has no database and is not public. Docker Compose starts all of it with one command.

## Glossary

| Term | Meaning here |
| :-- | :-- |
| Semester | A batch, year, semester and exam year, with a student list and courses |
| Course | A theory, lab or viva course with a code and a credit |
| Slot | The place of one marksheet in a course: `tutorial`, `examiner1`, `final`, … It sets the maximum mark |
| Document or marksheet | The uploaded file in a slot, with its pages and rows |
| Roster | The exam rolls or class rolls of the semester, which a marksheet is checked against |
| Problem | Something that blocks the result, for example a missing marksheet |
| Notice | Something good to know that blocks nothing, for example blank marks |
| Record or row | One student: `roll`, `mark`, the original readings and any `issues` |
| Raw reading | What was read from the page (`raw_roll`, `raw_mark`). Edits never change it |
| Layout | Where the roll column, marks column and row area are on a page |
| Box | `[left, top, right, bottom]` as fractions of the page from 0 to 1 |
| Method | How a row was read: `PDF text`, `Spreadsheet`, `Local OCR` or `Manual` |
| Issue | A validation problem, for example `Duplicate roll` |
| Version | A number that goes up with every saved change. It detects conflicting edits |
| NDJSON | One JSON object per line. Lets us stream progress |
| Extractor | The internal Python service |

Code blocks are copied from the source files named above them. If the code changes, the file wins.
