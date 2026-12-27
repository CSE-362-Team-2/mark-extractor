import { Hono } from "hono";
import {
  addRow,
  deleteRow,
  reextract,
  updateRow,
  updateSettings,
} from "../controllers/reviewController.js";
import type { AuthEnv } from "../types/userType.js";

// Rows, validation settings and re-extraction (Part 3).
// Mounted at /api/documents, behind documentsLimiter and authMiddleware.
const reviewRoutes = new Hono<AuthEnv>();

reviewRoutes.post("/:id/rows", addRow);
reviewRoutes.patch("/:id/rows/:rowId", updateRow);
reviewRoutes.delete("/:id/rows/:rowId", deleteRow);
reviewRoutes.patch("/:id/settings", updateSettings);
reviewRoutes.post("/:id/reextract", reextract);

export default reviewRoutes;
