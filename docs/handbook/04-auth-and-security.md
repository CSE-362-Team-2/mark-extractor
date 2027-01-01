# 4. Authentication and security

[Handbook](README.md) · Previous: [Database](03-database.md) · Next: [Upload and extraction jobs](05-upload-and-jobs.md)

**Authentication** asks who you are (login). **Authorisation** asks what you may do (roles, ownership).

## Passwords

We never store a password, only a **bcrypt hash**. A hash cannot be turned back into the password. At login, bcrypt hashes the input again and compares.

```
$2b$10$N9qo8uLOickgx2ZMRZoMye...
 |   |  \__ 22 characters of salt, then the hash
 |   \_____ cost 10 = 2^10 rounds
 \_________ algorithm version
```

- **Salt:** random data that is different for each user. Two people with the same password get different hashes, and precomputed tables are useless.
- **Cost:** makes each attempt deliberately slow. That is unnoticeable for one login, but very expensive for someone guessing billions of passwords. SHA-256 is designed to be fast, so it is the wrong tool here.
- **72 bytes:** bcrypt ignores anything longer. We refuse such passwords instead of silently cutting them. The limit is in bytes, and a Bengali letter takes three.

Creating the user:

[`server/src/models/userModel.ts`](../../server/src/models/userModel.ts)

```ts
// The role is never a parameter: registration can only create normal users.
// Returns null when the email is already taken.
async create(
  name: string,
  email: string,
  hashedPassword: string,
): Promise<SafeUser | null> {
  const query = `
    INSERT INTO users (name, email, password)
    VALUES ($1, $2, $3)
    ON CONFLICT (email) DO NOTHING
    RETURNING id, name, email, role, created_at, updated_at
  `;
  const res = await pool.query(query, [name, email, hashedPassword]);
  return res.rows[0] || null;
},
```

- The function has no `role` parameter, so sending `"role": "admin"` during registration has no effect.
- `ON CONFLICT DO NOTHING` returns no row if the email exists. The controller answers 409. This is safe even for two simultaneous requests.
- `RETURNING` lists the columns, so the password hash is never sent back.

Admins come from `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` when the server starts, or from `pnpm seed` in development.

## Login

[`server/src/controllers/authController.ts`](../../server/src/controllers/authController.ts)

```ts
const found = await UserModel.findByEmail(email);
if (!found || !(await bcrypt.compare(password, found.password))) {
  return c.json({ errCode: 233, errMsg: "Invalid credentials" }, 401);
}

const { password: _hash, ...user } = found;
return c.json(
  { message: "Login successful", user, token: tokenFor(user) },
  200,
);
```

An unknown email and a wrong password give the same message. Otherwise the login form would tell an attacker which emails have an account.

## JSON Web Tokens

After login, the server sends a signed token. The client sends it with each request in the header `Authorization: Bearer <token>`.

A JWT has three Base64URL parts: `header.payload.signature`. Decoded, one of ours contains:

```json
{ "alg": "HS256", "typ": "JWT" }
{ "id": 1, "name": "Demo Teacher", "email": "demo@example.com", "role": "user",
  "iat": 1798445903, "exp": 1799050703 }
```

The signature is `HMAC-SHA256(header + "." + payload, JWT_SECRET)`.

- **Anyone can read a token**, because it is encoded, not encrypted. So it contains no secrets.
- **Nobody can change it** without the secret. Changing `"user"` to `"admin"` makes the signature wrong and gives 401.
- `exp − iat` is 604800 seconds: the token is valid for 7 days.

[`server/src/utils/jwt.ts`](../../server/src/utils/jwt.ts)

```ts
export const signToken = (payload: JwtPayload): string => {
  return jwt.sign(payload, env.jwt.secret, {
    expiresIn: env.jwt.expiresIn,
  } as jwt.SignOptions);
};

export const verifyToken = (token: string): JwtPayload => {
  return jwt.verify(token, env.jwt.secret) as JwtPayload;
};
```

**JWT or sessions?** With sessions, the server stores who is logged in and looks it up each time. With a JWT, it only checks a signature. The price is that we cannot cancel a token early.

**What that means in practice** (we tested it):

| Situation | Result |
| :-- | :-- |
| Log out | The browser deletes the token. A copied token would work until it expires |
| An admin is changed to a normal user | The old token still says `admin` until it expires |
| The account is deleted | `/me` gives 404 and the client logs out. The semester list is empty, and creating a semester fails with 500 because the foreign key does not exist |

The usual improvements are short-lived access tokens with refresh tokens, or a `token_version` column that is compared on each request.

## Roles and ownership

[`server/src/routes/authRoutes.ts`](../../server/src/routes/authRoutes.ts)

```ts
// RBAC - admin only
authRoutes.get(
  "/users",
  authGeneralLimiter,
  authMiddleware,
  authorize("admin"),
  getAllUsers,
);
```

The order matters: `authorize` needs the user that `authMiddleware` stored. Hiding the Users page in React is only for convenience. The 403 from the server is the real protection.

Ownership is checked in SQL with `AND user_id = $2`, for semesters, courses and documents. A missing check of this kind is called **IDOR** (insecure direct object reference): changing the id in a URL to see someone else's data. We answer **404, not 403**, because 403 would confirm that the semester or document exists. Admins do not get access to other people's marksheets either. They only see the user list.

## Rate limiting

[`server/src/middleware/rateLimitMiddleware.ts`](../../server/src/middleware/rateLimitMiddleware.ts)

```ts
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
```

This is a **fixed window** counter per IP address: 10 logins per minute, 5 registrations, 60 other auth requests and 600 requests for semesters, courses and documents together. It slows down password guessing.

- Each limiter has its own `Map`, so many registrations do not block logins.
- **Closures:** `store` belongs to the returned function and lives as long as the server.
- `Retry-After` tells the client how long to wait.
- **Weak point of a fixed window:** 10 requests at the end of one minute and 10 at the start of the next are both allowed. A sliding window or token bucket is smoother.
- The counters are in memory. They reset on restart, and several servers would each count separately. Redis would solve both.
- The IP comes from `X-Forwarded-For`, which a client could fake. In our setup Caddy sets the value itself, and port 5000 is only open on the machine itself.

## Attacks and defences

| Attack | Defence in this project |
| :-- | :-- |
| SQL injection | Parameters in every query |
| Cross-site scripting (XSS) | React escapes text. We never insert raw HTML |
| Cross-site request forgery (CSRF) | The token is in a header that the browser never adds by itself, unlike a cookie |
| IDOR | `user_id` in every query for a semester, course or document |
| Privilege escalation | `role` is never read from the request |
| Password guessing | bcrypt and rate limits |
| Path traversal (`../../etc/passwd`) | Paths are built only from a checked UUID, an extension and a page number |
| Disguised files | The first bytes must match the extension |
| Huge uploads | 50 MB limit while reading, 50 pages, limited image size, 2000 rows |
| Spreadsheet formula injection | Names and rolls are written as text cells, never as formulas ([chapter 7](07-results.md#formula-injection)) |
| Zip bombs (a small .xlsx that unpacks to gigabytes) | The unpacked size is checked before the file is opened |
| Leaking details in errors | Generic message, details only in the log |
| Exposed internal services | Database, API and extractor ports are bound to `127.0.0.1` |
| Sniffing, framing | Security headers from `secureHeaders()`, HTTPS from Caddy in production |

## What we would improve

- **The token is in `localStorage`.** If an XSS hole existed, a script could read it. An `HttpOnly` cookie would prevent that but would need CSRF protection. A Content Security Policy would also help.
- **Timing.** A login with an unknown email skips bcrypt and is faster, so careful measurement could still reveal which emails exist. Registration reveals it too, with 409. Comparing against a dummy hash and confirming by email would fix these.
- **No email verification or password reset.** Both need an email service.
- **Weak password rule.** Six characters is short. Eight or more, plus a check against common passwords, would be better.

## Personal data

Marksheets contain student data. Text recognition, including handwriting, runs on our own server, not in a cloud service. The OCR models are inside the image, and the tests prove that recognition works with networking blocked. Every fixture in the repository uses invented students.
