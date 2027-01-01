import { Hono } from "hono";
import {
  addRow,
  deleteRow,
  reextract,
  setMark,
  updateRow,
} from "../controllers/reviewController.js";
import type { AuthEnv } from "../types/userType.js";

// Rows and re-extraction.
// Mounted at /api/documents, behind documentsLimiter and authMiddleware.
const reviewRoutes = new Hono<AuthEnv>();

reviewRoutes.post("/:id/rows", addRow);
reviewRoutes.patch("/:id/rows/:rowId", updateRow);
reviewRoutes.delete("/:id/rows/:rowId", deleteRow);
reviewRoutes.put("/:id/marks/:examRoll", setMark);
reviewRoutes.post("/:id/reextract", reextract);

export default reviewRoutes;
