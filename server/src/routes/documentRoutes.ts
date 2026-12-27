import { Hono } from "hono";
import type { AuthEnv } from "../types/userType.js";

// Upload, extraction jobs and the document library (Part 2).
// Mounted at /api/documents, behind documentsLimiter and authMiddleware.
const documentRoutes = new Hono<AuthEnv>();

export default documentRoutes;
