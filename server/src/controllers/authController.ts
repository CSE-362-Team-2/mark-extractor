import type { Context } from "hono";
import bcrypt from "bcryptjs";
import { UserModel } from "../models/userModel.js";
import type { AuthEnv, SafeUser } from "../types/userType.js";
import { signToken } from "../utils/jwt.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const cleanText = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

const tokenFor = ({ id, name, email, role }: SafeUser): string =>
  signToken({ id, name, email, role });

// POST /api/auth/register
export const register = async (c: Context) => {
  try {
    const body = await c.req.json().catch(() => null);
    if (!body) {
      return c.json({ errCode: 210, errMsg: "Invalid JSON body" }, 400);
    }

    // Any `role` in the body is ignored: public registration creates users only.
    const name = cleanText(body.name);
    const email = cleanText(body.email).toLowerCase();
    const password = typeof body.password === "string" ? body.password : "";

    if (!name) {
      return c.json({ errCode: 211, errMsg: "Name is required" }, 400);
    }
    if (name.length < 3) {
      return c.json(
        { errCode: 212, errMsg: "Name must be at least 3 characters" },
        400,
      );
    }
    if (name.length > 100) {
      return c.json(
        { errCode: 213, errMsg: "Name must be at most 100 characters" },
        400,
      );
    }
    if (!email) {
      return c.json({ errCode: 214, errMsg: "Email is required" }, 400);
    }
    if (email.length > 255 || !EMAIL.test(email)) {
      return c.json({ errCode: 215, errMsg: "Invalid email format" }, 400);
    }
    if (!password) {
      return c.json({ errCode: 216, errMsg: "Password is required" }, 400);
    }
    if (password.length < 6) {
      return c.json(
        { errCode: 217, errMsg: "Password must be at least 6 characters" },
        400,
      );
    }
    // bcrypt only uses the first 72 bytes of a password.
    if (bcrypt.truncates(password)) {
      return c.json(
        { errCode: 218, errMsg: "Password must be at most 72 bytes" },
        400,
      );
    }

    const user = await UserModel.create(
      name,
      email,
      await bcrypt.hash(password, 10),
    );
    if (!user) {
      return c.json({ errCode: 219, errMsg: "Email already registered" }, 409);
    }

    return c.json(
      {
        message: "User registered successfully",
        user,
        token: tokenFor(user),
      },
      201,
    );
  } catch (error) {
    console.error("Register error:", error);
    return c.json(
      {
        errCode: 222,
        errMsg: "Failed to register user due to internal server error",
      },
      500,
    );
  }
};

// POST /api/auth/login
export const login = async (c: Context) => {
  try {
    const body = await c.req.json().catch(() => null);
    if (!body) {
      return c.json({ errCode: 230, errMsg: "Invalid JSON body" }, 400);
    }

    const email = cleanText(body.email).toLowerCase();
    const password = typeof body.password === "string" ? body.password : "";

    if (!email) {
      return c.json({ errCode: 231, errMsg: "Email is required" }, 400);
    }
    if (!password) {
      return c.json({ errCode: 232, errMsg: "Password is required" }, 400);
    }

    const found = await UserModel.findByEmail(email);
    if (!found || !(await bcrypt.compare(password, found.password))) {
      return c.json({ errCode: 233, errMsg: "Invalid credentials" }, 401);
    }

    const { password: _hash, ...user } = found;
    return c.json(
      { message: "Login successful", user, token: tokenFor(user) },
      200,
    );
  } catch (error) {
    console.error("Login error:", error);
    return c.json(
      { errCode: 234, errMsg: "Failed to login due to internal server error" },
      500,
    );
  }
};

// GET /api/auth/me - protected (any authenticated user)
export const getMe = async (c: Context<AuthEnv>) => {
  try {
    const user = await UserModel.findById(c.get("user").id);
    if (!user) {
      return c.json({ errCode: 235, errMsg: "User not found" }, 404);
    }
    return c.json({ user }, 200);
  } catch (error) {
    console.error("GetMe error:", error);
    return c.json({ errCode: 236, errMsg: "Failed to fetch user" }, 500);
  }
};

// GET /api/auth/users - protected + admin only
export const getAllUsers = async (c: Context<AuthEnv>) => {
  try {
    const users = await UserModel.findAll();
    return c.json({ users, count: users.length }, 200);
  } catch (error) {
    console.error("GetAllUsers error:", error);
    return c.json({ errCode: 242, errMsg: "Failed to fetch users" }, 500);
  }
};
