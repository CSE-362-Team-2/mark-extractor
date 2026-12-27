import { Hono } from "hono";
import type { AuthEnv } from "../types/userType.js";

// Spreadsheet columns and exports (Part 4).
// Mounted at /api/documents, behind documentsLimiter and authMiddleware.
const columnRoutes = new Hono<AuthEnv>();

export default columnRoutes;
