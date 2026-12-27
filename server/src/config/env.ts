import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

// The .env file lives in the repository root and is shared with Docker Compose.
// Works from both src/config (tsx) and dist/config (node).
const serverRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
dotenv.config({ path: path.join(serverRoot, "../.env"), quiet: true });

const isProduction = process.env.NODE_ENV === "production";

// Empty values count as unset, so Docker Compose can pass variables through.
const read = (key: string): string | undefined =>
  process.env[key]?.trim() || undefined;

const str = (key: string, fallback: string): string => read(key) ?? fallback;

const int = (key: string, fallback: number): number => {
  const parsed = Number(read(key));
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const bool = (key: string, fallback: boolean): boolean => {
  const raw = read(key)?.toLowerCase();
  if (raw === undefined) return fallback;
  return !["false", "0", "disabled"].includes(raw);
};

// Has a development default, but must be set explicitly in production.
const secret = (key: string, devFallback: string): string => {
  const value = read(key);
  if (value) return value;
  if (isProduction) {
    throw new Error(`${key} must be set in production`);
  }
  return devFallback;
};

export const env = {
  isProduction,
  port: int("PORT", 5000),
  db: {
    host: str("POSTGRES_HOST", "127.0.0.1"),
    port: int("POSTGRES_PORT", 5432),
    name: str("POSTGRES_DB_NAME", "markextractor_dev"),
    user: str("POSTGRES_USER", "postgres"),
    password: secret("POSTGRES_PASSWORD", "devpassword123"),
  },
  jwt: {
    secret: secret("JWT_SECRET", "dev_jwt_secret_change_in_production"),
    expiresIn: str("JWT_EXPIRES_IN", "7d"),
  },
  admin: {
    email: read("ADMIN_EMAIL"),
    password: read("ADMIN_PASSWORD"),
  },
  rateLimit: {
    enabled: bool("RATE_LIMIT_ENABLED", true),
    windowMs: int("RATE_LIMIT_WINDOW_MS", 60_000),
    registerMax: int("RATE_LIMIT_REGISTER_MAX", 5),
    loginMax: int("RATE_LIMIT_LOGIN_MAX", 10),
    generalMax: int("RATE_LIMIT_GENERAL_MAX", 60),
    documentsMax: int("RATE_LIMIT_DOCUMENTS_MAX", 600),
  },
  extractorUrl: str("EXTRACTOR_URL", "http://127.0.0.1:8001").replace(
    /\/+$/,
    "",
  ),
  uploadDir: path.resolve(serverRoot, str("UPLOAD_DIR", "uploads")),
};
