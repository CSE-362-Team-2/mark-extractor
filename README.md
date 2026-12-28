# Result Desk (Mark Extractor)

Upload a printed marksheet as a PDF or image, check the extracted rolls and marks against the original, and export them to Excel or CSV.

| Folder | What it is |
| :-- | :-- |
| `client/` | React + Vite, served by nginx |
| `server/` | Hono + TypeScript REST API (MVC) with PostgreSQL |
| `extractor/` | Internal Python service that reads PDFs and images, see [its README](extractor/README.md) |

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

**4. Open <http://localhost>**, choose to create an account, and upload a marksheet. Two samples with invented students are included:

- [`server/tests/fixtures/sample-marksheet.pdf`](server/tests/fixtures/sample-marksheet.pdf), a printed PDF
- [`server/tests/fixtures/sample-scan.png`](server/tests/fixtures/sample-scan.png), a scan that is read with OCR

Check the rows beside the original, then choose **Export** to build the spreadsheet and download it as Excel or CSV.

The button at the top switches between the light and dark theme, and `Ctrl K` finds a document by name.

The [five-minute lab demo](docs/DEMO.md) walks through every feature. The [handbook](docs/handbook/README.md) explains how everything works, with a question bank.

### Stop, restart and reset

```bash
docker compose stop      # pause, keeps everything
docker compose start     # continue
docker compose down      # remove the containers, keeps accounts and documents
docker compose down -v   # also delete all accounts and documents
```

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
pnpm seed      # demo accounts and two sample documents
pnpm dev       # http://localhost:5000
```

In a second terminal, from the repository root:

```bash
cd client
pnpm install
pnpm dev       # open http://localhost:5173, which proxies /api to the server
```

`pnpm seed` can be run again at any time to reset the sample documents. It creates:

| Account | Email | Password |
| :-- | :-- | :-- |
| User, with two documents | `demo@example.com` | `demo12345` |
| Admin | `admin@example.com` | `admin12345` |

The sample documents are only visible when the server runs with `pnpm dev`, because their files are stored in `server/uploads/`.

## Configuration

Every setting is listed in [`.env.example`](.env.example) and read in one place, [`server/src/config/env.ts`](server/src/config/env.ts). In production the server refuses to start without `POSTGRES_PASSWORD` and `JWT_SECRET`.

## API tests

With the seeded development server running with `RATE_LIMIT_ENABLED=false pnpm dev`:

```bash
./.github/scripts/run-api-tests.sh        # all collections

# one collection
cd server && pnpm dlx newman@6 run tests/postman/documents.json --working-dir tests/fixtures
```

API documentation is in [`server/docs/`](server/docs/). The extractor has its own [tests](extractor/README.md#tests).

## Branches and deployment

Pull requests go into `dev`. CI builds the images, lints the client, and runs the extractor tests and every Postman collection. Pushing to `main` or `release` deploys to the VM, where Caddy obtains HTTPS certificates for the domains in `SITE_ADDRESS`.

| Service | Address |
| :-- | :-- |
| Caddy (entrypoint) | `http://localhost`, ports 80 and 443 |
| Server | `http://localhost:5000` (this machine only) |
| Extractor | `http://localhost:8001` (this machine only) |
| PostgreSQL | `localhost:5432` (this machine only) |

The original single-user Python app is preserved at the tag `legacy-ui`.

## License

[MIT](LICENSE). Third-party components are listed for the [extractor](extractor/THIRD_PARTY_NOTICES.md) and the [client](client/THIRD_PARTY_NOTICES.md).
