import type { Context, Next } from "hono";
import { env } from "../config/env.js";

type Bucket = {
  count: number;
  resetTime: number;
};

// Caddy sets X-Forwarded-For itself and ignores the value a client sends.
const getClientIp = (c: Context): string => {
  const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || c.req.header("x-real-ip")?.trim() || "anonymous";
};

// Each limiter has its own store, so register spam doesn't eat login budget.
const createLimiter = (max: number, errMsg: string) => {
  const store = new Map<string, Bucket>();

  return async (c: Context, next: Next) => {
    if (!env.rateLimit.enabled) {
      await next();
      return;
    }
    const now = Date.now();
    const key = getClientIp(c);
    let bucket = store.get(key);
    if (!bucket || bucket.resetTime <= now) {
      bucket = { count: 0, resetTime: now + env.rateLimit.windowMs };
      store.set(key, bucket);
    }
    // Lazy prune occasionally to bound memory
    if (store.size > 10000 && Math.random() < 0.01) {
      for (const [k, b] of store) {
        if (b.resetTime <= now) store.delete(k);
      }
    }
    bucket.count += 1;
    const retryAfter = Math.max(1, Math.ceil((bucket.resetTime - now) / 1000));
    c.header("RateLimit-Limit", String(max));
    c.header("RateLimit-Remaining", String(Math.max(0, max - bucket.count)));
    c.header("RateLimit-Reset", String(Math.ceil(bucket.resetTime / 1000)));
    if (bucket.count > max) {
      c.header("Retry-After", String(retryAfter));
      return c.json(
        {
          errCode: 429,
          errMsg: `Too Many Requests: ${errMsg}. Retry after ${retryAfter}s`,
          retryAfter,
        },
        429,
      );
    }
    await next();
  };
};

export const registerLimiter = createLimiter(
  env.rateLimit.registerMax,
  "register rate limit exceeded",
);
export const loginLimiter = createLimiter(
  env.rateLimit.loginMax,
  "login rate limit exceeded",
);
export const authGeneralLimiter = createLimiter(
  env.rateLimit.generalMax,
  "rate limit exceeded",
);
// Generous: the client polls for progress and loads page images.
export const documentsLimiter = createLimiter(
  env.rateLimit.documentsMax,
  "rate limit exceeded",
);
