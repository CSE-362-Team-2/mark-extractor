import { Hono } from "hono";
import {
  cancelDocument,
  deleteDocument,
  getDocument,
  getDocuments,
  getPageImage,
  getSource,
  uploadDocument,
} from "../controllers/documentController.js";
import { uploadLimit } from "../middleware/uploadMiddleware.js";
import type { AuthEnv } from "../types/userType.js";

// Upload, extraction jobs and the document library (Part 2).
// Mounted at /api/documents, behind documentsLimiter and authMiddleware.
const documentRoutes = new Hono<AuthEnv>();

documentRoutes.get("/", getDocuments);
documentRoutes.post("/", uploadLimit, uploadDocument);
documentRoutes.get("/:id", getDocument);
documentRoutes.delete("/:id", deleteDocument);
documentRoutes.post("/:id/cancel", cancelDocument);
documentRoutes.get("/:id/source", getSource);
documentRoutes.get("/:id/pages/:number", getPageImage);

export default documentRoutes;
