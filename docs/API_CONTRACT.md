# CareSync Backend API Contract (Server Step 02 — Authentication & Authorization)

> **Alignment:** Synchronized directly with the existing Next.js client (`C:\PH\A10\client\docs\auth-api-contract.md` & `src/features/auth/`).
> Endpoints marked **Implemented** are active now; remaining domain modules are **Planned** for Server Steps 03–10.

---

## 01. Architecture & Proxy Expectations

- **API Base Path:** `/api` (no `/v1` prefix)
- **Local Development URL:** `http://localhost:5000`
- **Next.js Client Compatibility:** Client issues cookie-authenticated requests (`withCredentials: true`) to same-origin `/api/*`, rewritten by `client/next.config.ts` to `${API_ORIGIN}/api/*`.
- **CORS Allowlist:** Exact normalized origin match against `CLIENT_URL` and `ALLOWED_ORIGINS` with `credentials: true`.
- **Authentication Cookies:**
  - Name: `caresync_access` (configurable via `AUTH_COOKIE_NAME`)
  - Flags: `httpOnly: true`, `secure: NODE_ENV === 'production'` (or when `AUTH_COOKIE_SAMESITE=none`), `sameSite: 'lax'` default (or configured policy), `path: '/'`, `maxAge: 7 days` (`AUTH_COOKIE_MAX_AGE_DAYS`).
  - Cache-Control: `no-store, no-cache, must-revalidate, private` on all auth endpoints.
- **CSRF Protection (`src/middlewares/csrfProtection.ts`):** Cookie-authenticated state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) verify Fetch metadata (`Sec-Fetch-Site !== 'cross-site'`) and require trusted `Origin` or `Referer` headers matching `ALLOWED_ORIGINS`. Future payment webhook routes will use independent server-side SSLCommerz validation without browser session cookies.
- **Session Invalidation (`tokenVersion`):** Issuing JWTs embeds `{ sub, role, tokenVersion }` signed with `HS256` (`JWT_SECRET`). Every `authenticate` check validates DB existence, checks `user.tokenVersion === jwt.tokenVersion`, confirms `accountStatus !== 'suspended'`, and reads the live DB role. Calling `POST /api/auth/logout` increments `tokenVersion` when a valid session cookie is present and clears the cookie with matching scope.

---

## 02. Response, Error & Pagination Envelopes

### Success Response
```json
{
  "success": true,
  "message": "Login successful.",
  "data": {
    "user": {
      "id": "676b2d4f0a1234567890abcd",
      "name": "Example Patient",
      "email": "patient@example.com",
      "profileImage": "https://i.ibb.co/example/avatar.jpg",
      "role": "patient",
      "accountStatus": "active",
      "createdAt": "2026-12-25T03:00:00.000Z",
      "updatedAt": "2026-12-25T03:00:00.000Z"
    }
  }
}
```

### Error Response (`src/middlewares/errorHandler.ts`)
```json
{
  "success": false,
  "message": "Invalid email or password.",
  "code": "INVALID_CREDENTIALS"
}
```

### Shared Domain Values (`src/constants/app.constants.ts`)
- **Roles (`UserRole`):** `"patient"` | `"operator"` | `"admin"` (public registration permits only `"patient"` and `"operator"`)
- **Account Statuses:** `"active"` | `"suspended"` | `"pending"`
- **Operator Application Status (`professionalApplicationStatus`):** `"not-submitted"` | `"pending"` | `"approved"` | `"rejected"`
- **Serialized Operator `verificationStatus`:** `"Pending"` | `"Approved"` | `"Rejected"` | `"Verified"` | `"Suspended"`

---

## 03. Authentication Endpoints (Implemented — Server Step 02)

### 1. `POST /api/auth/register`
- **Auth:** Public (`registerRateLimiter` + Zod validation).
- **Body:** `{ name, email, password, role: "patient" | "operator", profileImage }`
  - `password`: min `6` chars, max `72` UTF-8 bytes, at least 1 uppercase (`A-Z`) and 1 lowercase (`a-z`).
  - `role: "admin"` and unexpected privileged fields (`isVerified`, `professionalApplicationStatus`, `accountStatus`, `tokenVersion`) cannot elevate privileges.
  - Operators initialize with `professionalApplicationStatus: "pending"`, `isVerified: false`, and cannot access `requireApprovedOperator`-guarded endpoints until approved in Step 03+.
- **Response (`201 Created`):** Sets HttpOnly `caresync_access` cookie and returns `{ success: true, message, data: { user } }`.
- **Errors:** `400 VALIDATION_ERROR`, `409 EMAIL_ALREADY_EXISTS`, `429 RATE_LIMITED`.

### 2. `POST /api/auth/login`
- **Auth:** Public (`loginRateLimiter` + Zod validation).
- **Body:** `{ email, password }`
- **Behavior:** Normalizes email, verifies bcryptjs hash (`saltRounds = 12`), checks `accountStatus !== "suspended"`, updates `lastLoginAt`, sets HttpOnly cookie, and returns safe user.
- **Errors:** `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS`, `403 ACCOUNT_SUSPENDED`, `429 RATE_LIMITED`.

### 3. `POST /api/auth/google` *(Live Google OAuth verification pending `GOOGLE_CLIENT_ID` configuration)*
- **Auth:** Public (`googleAuthRateLimiter` + Zod validation).
- **Body:** `{ credential, role?: "patient" | "operator" }`
- **Behavior:** Verifies Google ID token signature, audience, issuer, expiration, and `email_verified === true` via `google-auth-library`. Preserves stored role for existing users; creates eligible `"patient"` (or `"operator"`) accounts for new verified emails; refuses silent linking onto pre-existing local password accounts (`409 EMAIL_ALREADY_EXISTS`); returns `503 SERVICE_UNAVAILABLE` if `GOOGLE_CLIENT_ID` is unconfigured or Google verification service is unreachable.

### 4. `GET /api/auth/me`
- **Auth:** Protected (`authenticate` JWT cookie middleware).
- **Response (`200 OK`):** Returns `{ success: true, message, data: { user } }` (`Cache-Control: no-store`).
- **Errors:** `401 SESSION_EXPIRED`, `403 ACCOUNT_SUSPENDED`.

### 5. `POST /api/auth/logout`
- **Auth:** CSRF-protected cookie mutation (`clearAuthCookie`).
- **Behavior:** Increments DB `tokenVersion` when a valid cookie token is present so old cookies are revoked, clears cookie even on expired/missing cookies, and returns `200 OK` (`{ success: true, message: "Signed out successfully.", data: null }`).

---

## 04. Health & Foundation Endpoints (Implemented — Server Step 01)

| Endpoint | Method | Purpose | Status |
| --- | --- | --- | --- |
| `/` | `GET` | Service identity & version | Implemented |
| `/api/health` | `GET` | Lightweight process liveness check | Implemented |
| `/api/health/ready` | `GET` | Database readiness probe (`200` / `503`) | Implemented |

---

## 05. Reusable Authorization Middleware Matrix (Step 02)

- `authenticate`: Verifies cookie JWT + live MongoDB user + `tokenVersion` + `accountStatus !== 'suspended'`.
- `authorize(...roles)`: Enforces server-derived DB role membership (`401` / `403`).
- `requireApprovedOperator`: Ensures `role === 'operator'`, `accountStatus === 'active'`, and approved professional status (`403 OPERATOR_NOT_APPROVED`).

---

## 06. Demonstration Account Seeding (`src/scripts/seedDemoUsers.ts`)

- Command: `npm run seed:demo-users`
- Requires explicit `DEMO_SEED_ENABLED=true`, blocks execution when `NODE_ENV=production`, hashes passwords via `bcryptjs`, reads `DEMO_ADMIN_EMAIL`/`DEMO_ADMIN_PASSWORD` (and optional patient/operator env pairs), skips existing emails without resetting passwords or escalating existing roles, and disconnects MongoDB upon completion.

---

## 07. Planned Server Modules (Steps 03–10)

- **Step 03:** `/api/profile*`, `/api/operator/profile`, `/api/operator/documents`, `/api/admin/users*`, `/api/admin/doctors*`
- **Step 04:** `/api/home`, `/api/departments`, `/api/clinics*`, `/api/doctors*`, `/api/admin/departments*`
- **Step 05:** `/api/slots*`, `/api/doctors/:id/availability*`
- **Step 06:** `/api/appointments*`, `/api/operator/appointments*`, `/api/admin/appointments*`
- **Step 07:** `/api/payments*`, `/api/admin/transactions*`
- **Step 08:** `/api/analytics/operator` (`$match`, `$group`, `$project`), `/api/analytics/patient`, `/api/admin/analytics`
- **Step 09:** `/api/ai/chat`, `/api/saved-specialists*`, `/api/appointments/:id/review`, `/api/contact`, `/api/admin/tickets*`
- **Step 10:** End-to-end verification, demo seeding & Render deployment
