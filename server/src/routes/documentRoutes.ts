import { Hono } from "hono";
import {
  cancelDocument,
  deleteDocument,
  getDocument,
  getPageImage,
  getSource,
} from "../controllers/documentController.js";
import type { AuthEnv } from "../types/userType.js";

// One uploaded marksheet: status, files and cancelling. Uploads are in courseRoutes.
// Mounted at /api/documents, behind documentsLimiter and authMiddleware.
const documentRoutes = new Hono<AuthEnv>();

documentRoutes.get("/:id", getDocument);
documentRoutes.delete("/:id", deleteDocument);
documentRoutes.post("/:id/cancel", cancelDocument);
documentRoutes.get("/:id/source", getSource);
documentRoutes.get("/:id/pages/:number", getPageImage);

export default documentRoutes;
