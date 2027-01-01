# Result Desk lab demo

## Architecture

```mermaid
flowchart LR
    Browser["Browser · React"] --> Caddy
    Caddy -->|Static assets| Client["nginx"]
    Caddy -->|/api| Server["Hono · auth, semesters, results"]
    Server -->|SQL| DB[("PostgreSQL · semesters, students, courses, marks")]
    Server --> Files[("Uploads · originals and page images")]
    Server -->|Spreadsheets, PDF, OCR, validation| Extractor["FastAPI · stateless"]
    Server -->|Result workbook| Caddy
```

The browser sends the session token to Hono. Hono checks ownership and document versions. The extractor reads the pages and validates the rows. Hono saves the rows, calculates totals and CGPA, and builds the workbook.

## Before class

Follow the [Docker instructions](../README.md#run-locally). Set a local admin email and password in the untracked `.env` before startup. Have a spreadsheet viewer installed. Use only the invented students in [`server/tests/fixtures`](../server/tests/fixtures): `students.csv`, `sample-scan.png`, `examiner1.csv`, `examiner2.csv` and `examiner3.csv`. Choose the light or dark theme that is easier to read on the projector.

Prepare one semester with a finished lab and viva course, so that the CGPA page has something to show. The [seeded demo semester](../README.md#development) has this already.

## Five minutes

| Time | Presenter | Live steps |
| :-- | :-- | :-- |
| 0:00–1:00 | Anindya | Show the diagram, open http://localhost and sign in. Create a semester with `students.csv` and show the template. In a separate browser profile, sign in as admin and open Users. |
| 1:00–2:15 | Maruf | Add a theory course. Without leaving the semester page, download a template, and upload the scan as the tutorial and the two examiner files. Show the progress and the list of open points. |
| 2:15–3:30 | Twaha | Open the tutorial marksheet. Compare a row with the original, edit a mark, and press R to confirm and go on. Refresh to show that it is saved. |
| 3:30–5:00 | Dipta | Show the student who needs the 3rd examiner and upload `examiner3.csv`. Explain which marks count. Double-click a mark in the result sheet and change it. Open Results & CGPA, download the workbook and show that the cells contain formulas. |

## Without internet

1. While online, build on the lab machine with `docker compose up -d --build`. Prepare the semester once and keep a copy of the downloaded workbook. The OCR model is bundled in the extractor image, and the fonts are bundled in the client.
2. Stop with `docker compose stop` to keep the containers, database and uploads. Disconnect from the network and rehearse with `docker compose start`. Check `docker compose ps` and open http://localhost. If the containers were removed but images remain, use `docker compose up -d --no-build --pull never` from the same directory.
3. If Docker is unavailable during the presentation, show the scan beside the saved workbook. Trace a request with the [API documentation](../server/docs/courses.md). Keep the diagram and this guide available locally.
