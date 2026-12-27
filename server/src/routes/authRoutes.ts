import { Hono } from "hono";
import {
  register,
  login,
  getMe,
  getAllUsers,
} from "../controllers/authController.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import {
  registerLimiter,
  loginLimiter,
  authGeneralLimiter,
} from "../middleware/rateLimitMiddleware.js";
import type { AuthEnv } from "../types/userType.js";

const authRoutes = new Hono<AuthEnv>();

// public routes (strict rate limits)
authRoutes.post("/register", registerLimiter, register);
authRoutes.post("/login", loginLimiter, login);

// protected routes - authentication required
authRoutes.get("/me", authGeneralLimiter, authMiddleware, getMe);

// RBAC - admin only
authRoutes.get(
  "/users",
  authGeneralLimiter,
  authMiddleware,
  authorize("admin"),
  getAllUsers,
);

export default authRoutes;
