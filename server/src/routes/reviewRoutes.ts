import { Hono } from "hono";
import type { AuthEnv } from "../types/userType.js";

// Rows, validation settings and re-extraction (Part 3).
// Mounted at /api/documents, behind documentsLimiter and authMiddleware.
const reviewRoutes = new Hono<AuthEnv>();

export default reviewRoutes;
