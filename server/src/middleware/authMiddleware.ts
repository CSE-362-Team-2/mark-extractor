import type { Context, Next } from "hono";
import { verifyToken } from "../utils/jwt.js";

export const authMiddleware = async (c: Context, next: Next) => {
  const authHeader = c.req.header("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return c.json(
      { errCode: 200, errMsg: "Unauthorized: Missing or invalid token" },
      401,
    );
  }

  try {
    c.set("user", verifyToken(authHeader.slice("Bearer ".length).trim()));
  } catch {
    return c.json(
      { errCode: 201, errMsg: "Unauthorized: Invalid or expired token" },
      401,
    );
  }
  // Outside the try block: an error in a later handler is not a token error.
  await next();
};
