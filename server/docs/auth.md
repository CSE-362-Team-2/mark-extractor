# Auth API Documentation

Accounts use JWTs. Send the token from register or login as `Authorization: Bearer <token>`. Tokens expire after `JWT_EXPIRES_IN` (default 7 days).

Errors always have this shape:

```json
{ "errCode": 233, "errMsg": "Invalid credentials" }
```

| Middleware | Fails with |
| :-- | :-- |
| `authMiddleware` | `401` code `200` without a token, code `201` for an invalid or expired one |
| `authorize("admin")` | `403` code `240` for other roles |
| Rate limiters | `429` code `429`, with a `Retry-After` header |

Default limits per IP and minute: 5 registrations, 10 logins, 60 other auth requests, 600 requests for semesters, courses and documents together.

## POST /api/auth/register

| Field | Type | Required | Description |
| :-- | :-- | :-- | :-- |
| `name` | `string` | **Yes** | 3 to 100 characters |
| `email` | `string` | **Yes** | Valid email, at most 255 characters. Stored in lower case |
| `password` | `string` | **Yes** | At least 6 characters and at most 72 bytes (the bcrypt limit) |

The new account always has the role `user`; a `role` in the body is ignored. Admins are created from `ADMIN_EMAIL` and `ADMIN_PASSWORD` when the server starts.

1. Success (`201 Created`)

```json
{
  "message": "User registered successfully",
  "user": {
    "id": 1,
    "name": "Demo Teacher",
    "email": "demo@example.com",
    "role": "user",
    "created_at": "2026-12-27T12:00:00.000Z",
    "updated_at": "2026-12-27T12:00:00.000Z"
  },
  "token": "eyJhbGciOiJIUzI1NiIs..."
}
```

2. Failure

| Status | `errCode` | Meaning |
| :-- | :-- | :-- |
| 400 | 210 | Invalid JSON body |
| 400 | 211, 212, 213 | Name missing, too short, too long |
| 400 | 214, 215 | Email missing, invalid |
| 400 | 216, 217, 218 | Password missing, too short, too long |
| 409 | 219 | Email already registered |
| 500 | 222 | Internal server error |

## POST /api/auth/login

Body: `email` and `password`. Success (`200 OK`) returns `message`, `user` and `token` as above.

| Status | `errCode` | Meaning |
| :-- | :-- | :-- |
| 400 | 230 | Invalid JSON body |
| 400 | 231, 232 | Email missing, password missing |
| 401 | 233 | Invalid credentials (the same for an unknown email and a wrong password) |
| 500 | 234 | Internal server error |

## GET /api/auth/me

Requires a token. Returns `{ "user": { ... } }`. Errors: `404` code `235` if the account no longer exists, `500` code `236`.

## GET /api/auth/users

Requires an admin token. Errors: `500` code `242`.

```json
{
  "users": [
    {
      "id": 1,
      "name": "Demo Teacher",
      "email": "demo@example.com",
      "role": "user",
      "created_at": "2026-12-27T12:00:00.000Z",
      "updated_at": "2026-12-27T12:00:00.000Z",
      "document_count": 2
    }
  ],
  "count": 1
}
```

## GET /api/health

Public. Returns `{ "status": "ok" }`.
