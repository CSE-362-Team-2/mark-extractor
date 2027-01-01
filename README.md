# Result Desk (Mark Extractor)

Prepare the results of a semester from its marksheets. Upload the tutorial, examiner, lab and viva sheets of every course as Excel, CSV, PDF, scan or photo, check the marks beside the original, and download one Excel workbook with the result sheet of each course and the CGPA.

| Folder | What it is |
| :-- | :-- |
| `client/` | React + Vite, served by nginx |
| `server/` | Hono + TypeScript REST API (MVC) with PostgreSQL |
| `extractor/` | Internal Python service that reads spreadsheets, PDFs and images, see [its README](extractor/README.md) |

```
Browser -> Caddy -> client (static files)
                 -> server (/api/*) -> PostgreSQL
                                    -> extractor (internal only)
```

## Run locally

You only need [Git](https://git-scm.com/) and [Docker](https://docs.docker.com/get-started/get-docker/) with Docker Compose and Buildx. Docker Desktop for Windows and macOS includes both, and must be running. On Linux, some distributions package them separately, for example as `docker-compose` and `docker-buildx`.

**1. Get the code and create the settings file.**

```bash
git clone https://github.com/CSE-362-Team-2/mark-extractor.git
cd mark-extractor
cp .env.example .env
```

In the Windows Command Prompt, use `copy .env.example .env` instead. The example values work as they are.

**2. Optional: add an admin account.** Fill in these two lines in `.env` to be able to open the Users page:

```
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=admin12345
```

**3. Build and start.**

```bash
docker compose up -d --build
```

The first build downloads the dependencies, so it needs internet and takes a few minutes. After that, the app also runs offline.

**4. Open <http://localhost>**, create an account, and follow the steps below.

## Prepare a semester

1. **New semester.** Enter the batch, year, semester and exam year, and upload the student list (class roll, exam roll, name). The dialog has a template.
2. **Add the courses** with code, name, credit and type.
3. **Upload the marksheets** straight from the semester page, or on the page of each course. Every one has a template with your students already filled in. Use it in Excel, or print it and fill it in by hand.

   | Type | Marksheets |
   | :-- | :-- |
   | Theory | Tutorial (40), 1st and 2nd examiner (60), 3rd examiner (60) only when needed |
   | Lab | Tutorial (60), final (40) |
   | Viva | One sheet (100) |

   Your own format works too. The sheet needs one column with exam rolls or class rolls, and the total to the right of it. Other columns are ignored.
4. **Check the rows** that need a look. `R` or `Enter` confirms a row and goes to the next one. Double-click a value to correct it in place, here or in the result sheet of the course.
5. **Results & CGPA** lists what is still open. When nothing is left, download the workbook.

How marks are calculated:

- **3rd examiner:** needed when the first two differ by more than 12 of the 60 marks (20%). The final mark is then the average of the 3rd and the closer of the other two; if both are equally close, the greater one. Otherwise it is the average of the first two.
- **Blank marks and `AB`** count as 0, and the course page lists the blank ones. Only a missing 3rd mark that is needed blocks the result.
- **CGPA** is weighted by credit, with two decimals. Totals are not rounded up: 79.5 gives 3.75.

**Handwritten marks** are read on your own computer and nothing is sent to a cloud service. The program can misread them, so every scanned row has to be confirmed. Rolls should be printed.

To try it without your own files, use the invented students in [`server/tests/fixtures`](server/tests/fixtures): `students.csv` for the semester, then `sample-scan.png` as the tutorial and `examiner1.csv`, `examiner2.csv` and `examiner3.csv` for a theory course.

The button at the top switches between the light and dark theme, and `Ctrl K` finds a semester or course. The sidebar shows all semesters with their courses as a file tree.

The [five-minute lab demo](docs/DEMO.md) walks through every feature. The [handbook](docs/handbook/README.md) explains how everything works, with a question bank.

### Stop, restart and reset

```bash
docker compose stop      # pause, keeps everything
docker compose start     # continue
docker compose down      # remove the containers, keeps accounts and semesters
docker compose down -v   # also delete all accounts and semesters
```

### Update from the version without semesters

The earlier version kept single documents without a semester. They cannot be assigned to a course, so **they are deleted when the new version starts for the first time**. Accounts stay. Download anything you still need before updating.

### If something goes wrong

Start with `docker compose ps` and `docker compose logs server`.

| Problem | What to do |
| :-- | :-- |
| `Copy .env.example to .env first` | Create `.env` as in step 1. |
| `the --mount option requires BuildKit` | Install Docker Buildx, then build again. |
| Port 80 or 443 is already in use | Stop the other program. Or, for port 80, change `"80:80"` to `"8080:80"` under `caddy` in `docker-compose.yml` and open <http://localhost:8080>. |
| Port 5000 is already in use | On macOS this is often AirPlay Receiver, which can be turned off in System Settings. |
| Port 5432 is already in use | Set another `POSTGRES_PORT` in `.env`, for example `5433`. |
| The server cannot log in to the database after `POSTGRES_PASSWORD` was changed | The database keeps its first password. Restore the old value, or run `docker compose down -v` to start again without any data. |

## Development

To change the code with live reload, run the database and extractor in Docker and the other two parts directly. This also needs [Node.js](https://nodejs.org/) 22 or higher and [pnpm](https://pnpm.io/installation).

```bash
docker compose stop server            # only if the full app is running: both use port 5000
docker compose up -d --build db extractor

cd server
pnpm install
pnpm seed      # demo accounts and a sample semester, needs the extractor
pnpm dev       # http://localhost:5000
```

In a second terminal, from the repository root:

```bash
cd client
pnpm install
pnpm dev       # open http://localhost:5173, which proxies /api to the server
```

`pnpm seed` can be run again at any time to reset the sample semester. It deletes every other semester of the demo user. It creates:

| Account | Email | Password |
| :-- | :-- | :-- |
| User, with one semester | `demo@example.com` | `demo12345` |
| Admin | `admin@example.com` | `admin12345` |

In the sample semester, CSE-303 has rows to check and two students who need a 3rd examiner. Page images are only visible when the server runs with `pnpm dev`, because the files are stored in `server/uploads/`.

## Configuration

Every setting is listed in [`.env.example`](.env.example) and read in one place, [`server/src/config/env.ts`](server/src/config/env.ts). In production the server refuses to start without `POSTGRES_PASSWORD` and `JWT_SECRET`.

## Tests

```bash
cd server && pnpm test     # rules for marks, CGPA and open points
```

API tests, with the seeded development server running with `RATE_LIMIT_ENABLED=false pnpm dev`:

```bash
./.github/scripts/run-api-tests.sh        # all collections

# one collection
cd server && pnpm dlx newman@6 run tests/postman/documents.json --working-dir tests/fixtures
```

API documentation is in [`server/docs/`](server/docs/). The extractor has its own [tests](extractor/README.md#tests).

## Branches and deployment

Pull requests go into `dev`. CI builds the images, lints the client, and runs the server unit tests, the extractor tests and every Postman collection. Pushing to `main` or `release` deploys to the VM, where Caddy obtains HTTPS certificates for the domains in `SITE_ADDRESS`.

| Service | Address |
| :-- | :-- |
| Caddy (entrypoint) | `http://localhost`, ports 80 and 443 |
| Server | `http://localhost:5000` (this machine only) |
| Extractor | `http://localhost:8001` (this machine only) |
| PostgreSQL | `localhost:5432` (this machine only) |

The original single-user Python app is preserved at the tag `legacy-ui`.

## License

[MIT](LICENSE). Third-party components are listed for the [extractor](extractor/THIRD_PARTY_NOTICES.md) and the [client](client/THIRD_PARTY_NOTICES.md).
