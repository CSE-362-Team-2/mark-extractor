import { Hono } from "hono";
import {
  deleteCourse,
  exportCourse,
  getCourse,
  getTemplate,
  updateCourse,
} from "../controllers/courseController.js";
import { uploadDocument } from "../controllers/documentController.js";
import { uploadLimit } from "../middleware/uploadMiddleware.js";
import type { AuthEnv } from "../types/userType.js";

// A course, its marksheet uploads and its result sheet.
// Mounted at /api/courses, behind documentsLimiter and authMiddleware.
const courseRoutes = new Hono<AuthEnv>();

courseRoutes.get("/:id", getCourse);
courseRoutes.patch("/:id", updateCourse);
courseRoutes.delete("/:id", deleteCourse);
courseRoutes.get("/:id/template/:slot", getTemplate);
courseRoutes.post("/:id/documents/:slot", uploadLimit, uploadDocument);
courseRoutes.get("/:id/export", exportCourse);

export default courseRoutes;
