import { Hono } from "hono";
import {
  createCourse,
  createSemester,
  deleteSemester,
  exportResults,
  getResults,
  getSemester,
  getSemesters,
  getStudentTemplate,
  replaceStudents,
  updateSemester,
} from "../controllers/semesterController.js";
import { uploadLimit } from "../middleware/uploadMiddleware.js";
import type { AuthEnv } from "../types/userType.js";

// Semesters, their students and their results.
// Mounted at /api/semesters, behind documentsLimiter and authMiddleware.
const semesterRoutes = new Hono<AuthEnv>();

semesterRoutes.get("/", getSemesters);
semesterRoutes.post("/", uploadLimit, createSemester);
semesterRoutes.get("/template", getStudentTemplate);
semesterRoutes.get("/:id", getSemester);
semesterRoutes.patch("/:id", updateSemester);
semesterRoutes.delete("/:id", deleteSemester);
semesterRoutes.put("/:id/students", uploadLimit, replaceStudents);
semesterRoutes.post("/:id/courses", createCourse);
semesterRoutes.get("/:id/results", getResults);
semesterRoutes.get("/:id/export", exportResults);

export default semesterRoutes;
