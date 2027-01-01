# 2. Backend foundations

[Handbook](README.md) · Previous: [Overview](01-overview.md) · Next: [Database](03-database.md)

## Theory: Node.js

Node runs our JavaScript on **one main thread** with an **event loop**. While a database query or file read is waiting, Node serves other requests. `await` pauses one function, not the server.

This suits an API that mostly waits for the database, disk and network. It does not suit heavy calculation: a long loop would block everyone. That is one more reason OCR runs in another service.

`await` one after the other is sequential. Independent work can overlap:

```ts
const [pages, records] = await Promise.all([
  DocumentModel.getPageData(document.id),
  DocumentModel.getRecords(document.id),
]);
```

## Theory: REST

A URL names a resource and the HTTP method says what to do with it.

| Method | Used for | Safe | Idempotent | Example |
| :-- | :-- | :-- | :-- | :-- |
| GET | Read | Yes | Yes | `GET /api/semesters` |
| POST | Create, or start an action | No | No | `POST /api/semesters/:id/courses` |
| PUT | Replace the whole thing | No | Yes | `PUT /api/semesters/:id/students` |
| PATCH | Change part of it | No | Not necessarily | `PATCH /api/courses/:id` |
| DELETE | Remove | No | Yes | `DELETE /api/semesters/:id` |

*Idempotent* means that repeating the request leaves the same state. Uploading the same student list twice gives the same list. Our versions add a detail for marksheets: repeating an edit with the old version gives 409, so it cannot change anything twice.

| Status | We use it when |
| :-- | :-- |
| 200, 201, 202, 204 | Done, created, accepted for later, done with no body |
| 400 | The input is malformed |
| 401 | Not logged in, or the token is invalid |
| 403 | Logged in, but not allowed (role) |
| 404 | Not found, **or it belongs to someone else** |
| 409 | Conflicts with the current state: stale version, still extracting, slot occupied, results not complete, email taken |
| 413, 415 | File too large, wrong file type |
| 422 | Well-formed, but the extractor cannot use it |
| 429 | Too many requests |
| 500, 503 | Our bug, or the extractor is unavailable |

## The entry point

[`server/src/index.ts`](../../server/src/index.ts)

```ts
const app = new Hono();

// Middleware. No CORS: the client is always served from the same origin.
app.use(secureHeaders());
app.use(logger());

// Healthcheck
app.get("/api/health", (c) => c.json({ status: "ok" }));

// Routes
app.route("/api/auth", authRoutes);

for (const path of ["/api/semesters", "/api/courses", "/api/documents"]) {
  app.use(`${path}/*`, documentsLimiter, authMiddleware);
}
app.route("/api/semesters", semesterRoutes);
app.route("/api/courses", courseRoutes);
app.route("/api/documents", documentRoutes);
app.route("/api/documents", reviewRoutes);

app.notFound((c) => c.json({ errCode: 404, errMsg: "Not found" }, 404));
app.onError((error, c) => {
  if (error instanceof HttpError) {
    return c.json(
      { errCode: error.errCode, errMsg: error.message },
      error.status,
    );
  }
  console.error("Unhandled error:", error);
  return c.json({ errCode: 500, errMsg: "Internal server error" }, 500);
});

try {
  await initDb();
  await failInterruptedDocuments();
} catch (error) {
  console.error("Error initializing database:", error);
  process.exit(1);
}

serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.log(`Server is running on http://localhost:${info.port}`);
});
```

What to notice:

- **Order matters.** Middleware runs in the order it is registered. `documentsLimiter` and `authMiddleware` are registered before the semester, course and document routes, so none of them can forget the login check.
- **Two route files share `/api/documents`.** One handles the file and its job, the other the review. Hono tries them in order.
- **No CORS.** The browser loads the page and the API from the same origin through Caddy (or Vite's proxy in development), so cross-origin access is never needed. Leaving it off is the safest setting.
- **The database starts first.** If it fails, the process exits with code 1 and Docker restarts it. A server without a database would only return errors.

## MVC in this project

```mermaid
flowchart LR
    R[Route] --> M[Middleware] --> C[Controller] --> O[Model] --> D[(PostgreSQL)]
    C --> U[Utils: extractor, files, results, workbook]
    C --> V["JSON response (the view is React)"]
```

| Layer | Allowed to | Not allowed to |
| :-- | :-- | :-- |
| Route | Connect a URL to middleware and a controller | Contain logic |
| Controller | Read input, call models and utils, choose status codes | Contain SQL |
| Model | Run parameterised SQL | Know about HTTP requests |
| Util | Do one job, such as calculating results | Decide what the response looks like |

A route file is only wiring:

[`server/src/routes/reviewRoutes.ts`](../../server/src/routes/reviewRoutes.ts)

```ts
const reviewRoutes = new Hono<AuthEnv>();

reviewRoutes.post("/:id/rows", addRow);
reviewRoutes.patch("/:id/rows/:rowId", updateRow);
reviewRoutes.delete("/:id/rows/:rowId", deleteRow);
reviewRoutes.put("/:id/marks/:examRoll", setMark);
reviewRoutes.post("/:id/reextract", reextract);

export default reviewRoutes;
```

**Where is the V in MVC?** The API returns JSON, and React turns it into the interface.

**One honest exception:** models can throw `HttpError`, which contains a status code. A strict design would throw a plain domain error and translate it in the controller. We accepted this small shortcut to avoid repeating the same translation in every controller.

## Middleware

A middleware receives the context `c` and `next`. It can stop the request by returning a response, or continue with `await next()`. Code after `next()` runs on the way back, like layers of an onion.

[`server/src/middleware/authMiddleware.ts`](../../server/src/middleware/authMiddleware.ts)

```ts
export const authMiddleware = async (c: Context, next: Next) => {
  const authHeader = c.req.header("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return c.json(
      { errCode: 200, errMsg: "Unauthorized: Missing or invalid token" },
      401,
    );
  }

  try {
    c.set("user", verifyToken(authHeader.slice("Bearer ".length).trim()));
  } catch {
    return c.json(
      { errCode: 201, errMsg: "Unauthorized: Invalid or expired token" },
      401,
    );
  }
  // Outside the try block: an error in a later handler is not a token error.
  await next();
};
```

`next()` is deliberately outside the `try`. Otherwise an error in any later handler would be reported as "invalid token".

`c.set("user", …)` passes data to later handlers. The type `AuthEnv` tells TypeScript that `c.get("user")` has an id, name, email and role.

A **middleware factory** is a function that returns a middleware, so one implementation can serve several cases:

[`server/src/middleware/roleMiddleware.ts`](../../server/src/middleware/roleMiddleware.ts)

```ts
export const authorize = (...allowedRoles: string[]) => {
  return async (c: Context, next: Next) => {
    const user = c.get("user");
    if (!user) {
      return c.json(
        { errCode: 200, errMsg: "Unauthorized: Missing or invalid token" },
        401,
      );
    }
    if (!user.role || !allowedRoles.includes(user.role)) {
      return c.json(
        { errCode: 240, errMsg: "Forbidden: Insufficient permissions" },
        403,
      );
    }
    await next();
  };
};
```

## Errors

Every error has the same shape, `{ "errCode": 302, "errMsg": "…" }`. The HTTP status is for general handling and `errCode` identifies the exact problem.

| Range | Area |
| :-- | :-- |
| 200–249 | Authentication |
| 300–349 | Documents and uploads |
| 350–399 | Review |
| 500–519 | Semesters and results |
| 520–539 | Courses |
| 429 | Rate limits |

Models, utils and controllers throw this class:

[`server/src/utils/httpError.ts`](../../server/src/utils/httpError.ts)

```ts
export class HttpError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly errCode: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
```

`app.onError` in `index.ts` turns it into a response. Anything else is a bug: the details go to the server log, and the user sees only "Internal server error". Stack traces can reveal file paths and queries, so they never leave the server.

The auth controller uses `try/catch` in each function instead, as in the reference project. Both styles return the same shape. The central handler is shorter and harder to forget.

## Checking input

TypeScript types do not exist at runtime. A request body is therefore `unknown` until it has been checked:

[`server/src/utils/reviewInput.ts`](../../server/src/utils/reviewInput.ts)

```ts
// Blank values are kept: a blank mark counts as 0 in the results, a blank roll
// is reported by the extractor.
export const parseRow = ({ roll, mark, reviewed = true }: Body): RowValues => {
  if (!isText(roll, 64) || !isText(mark, 64)) {
    throw new HttpError(
      400,
      352,
      "Roll and mark must be text of at most 64 characters",
    );
  }
  if (typeof reviewed !== "boolean") {
    throw new HttpError(400, 353, "`reviewed` must be true or false");
  }
  return { roll, mark, reviewed };
};
```

Details that are easy to overlook:

- A blank mark is **allowed**. It is stored as blank, and only the calculation counts it as 0. So the teacher can still see that nothing was there.
- Text is limited in length, and characters that PostgreSQL cannot store (NUL, broken Unicode pairs) are refused with 400 instead of failing later with 500.
- The client also checks input, but only for convenience. Anyone can send a request without our client.

**Why not a library such as Zod?** The reference project validates by hand, and the rules are few. With many more endpoints, a schema library would be the better choice.

## Configuration

All settings are read in one file, `config/env.ts`, following the "config in the environment" rule: the same code runs everywhere and secrets stay out of Git.

[`server/src/config/env.ts`](../../server/src/config/env.ts)

```ts
const str = (key: string, fallback: string): string => read(key) ?? fallback;

const int = (key: string, fallback: number): number => {
  const parsed = Number(read(key));
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const bool = (key: string, fallback: boolean): boolean => {
  const raw = read(key)?.toLowerCase();
  if (raw === undefined) return fallback;
  return !["false", "0", "disabled"].includes(raw);
};

// Has a development default, but must be set explicitly in production.
const secret = (key: string, devFallback: string): string => {
  const value = read(key);
  if (value) return value;
  if (isProduction) {
    throw new Error(`${key} must be set in production`);
```

In development there are defaults so the project starts easily. In production, a missing `JWT_SECRET` or `POSTGRES_PASSWORD` stops the server. Starting with a publicly known secret would let anyone create valid tokens.

## Starting after a crash

Jobs live in memory, so after a restart nothing is working on documents that were still queued or processing. They would look busy forever. The server marks them as failed at startup:

[`server/src/config/db.ts`](../../server/src/config/db.ts)

```ts
// Extraction jobs live in memory, so none can survive a server restart.
export const failInterruptedDocuments = async () => {
  await pool.query(
    `UPDATE documents
     SET status = 'error',
         progress = 'Extraction interrupted',
         error = 'The server stopped before extraction finished. Please upload this file again.',
         updated_at = NOW()
     WHERE status IN ('queued', 'processing', 'cancelling')`,
  );
};
```

## TypeScript and modules

- `"type": "module"` and `NodeNext` mean we use standard ES modules. Node requires the real file name in an import, and the compiled file ends in `.js`, so we write `./app.js` even though the source is `app.ts`.
- `strict` is on. `null` must be handled before a value is used.
- Useful types in the code: `Pick` and `Omit` build a type from another (`SafeUser = Omit<User, "password">`), generics keep the result type (`postJson<T>`), and unions such as `ExtractEvent` let TypeScript know which fields exist after checking `event.type`.
- `pnpm dev` runs TypeScript directly with `tsx`. `pnpm build` compiles it with `tsc` into `dist/`, which production runs with plain Node.

## Calling another service

`utils/extractorClient.ts` is the only file that knows the extractor's URLs. It has one typed function per endpoint and turns every failure into an `ExtractorError`:

[`server/src/utils/extractorClient.ts`](../../server/src/utils/extractorClient.ts)

```ts
const request = async (
  path: string,
  init: RequestInit = {},
): Promise<Response> => {
  let res: Response;
  try {
    res = await fetch(`${env.extractorUrl}${path}`, init);
  } catch (error) {
    if (init.signal?.aborted) throw error;
    console.error("Extractor request failed:", error);
    throw new ExtractorError(503, UNAVAILABLE);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      detail?: unknown;
    } | null;
    throw new ExtractorError(
      res.status,
      typeof body?.detail === "string"
        ? body.detail
        : "The extraction service could not process this request.",
    );
  }
  return res;
};
```

- `fetch` rejects only if no response arrived. A 422 or 500 is still a response, so `res.ok` must be checked.
- An aborted request is not a failure. It is passed on so the job can be marked as cancelled.
- Controllers translate the result: a status below 500 becomes **422** with the extractor's message, and anything else becomes **503** and "nothing was changed".
