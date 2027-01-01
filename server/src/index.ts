import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import { failInterruptedDocuments, initDb } from "./config/db.js";
import { env } from "./config/env.js";
import { authMiddleware } from "./middleware/authMiddleware.js";
import { documentsLimiter } from "./middleware/rateLimitMiddleware.js";
import authRoutes from "./routes/authRoutes.js";
import courseRoutes from "./routes/courseRoutes.js";
import documentRoutes from "./routes/documentRoutes.js";
import reviewRoutes from "./routes/reviewRoutes.js";
import semesterRoutes from "./routes/semesterRoutes.js";
import { HttpError } from "./utils/httpError.js";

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
