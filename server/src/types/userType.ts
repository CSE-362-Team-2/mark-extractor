export type UserRole = "user" | "admin";

export type User = {
  id: number;
  name: string;
  email: string;
  password: string;
  role: UserRole;
  created_at: Date;
  updated_at: Date;
};

export type SafeUser = Omit<User, "password">;

export type UserWithDocumentCount = SafeUser & { document_count: number };

export type JwtPayload = {
  id: number;
  name: string;
  email: string;
  role: UserRole;
};

// Hono environment for routes behind authMiddleware: c.get("user") is typed.
export type AuthEnv = { Variables: { user: JwtPayload } };
