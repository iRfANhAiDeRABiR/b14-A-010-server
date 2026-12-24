# CareSync — Telehealth API Server

Backend REST API for **CareSync — Next-Gen Telehealth & Specialist Care Booking Platform**, built with Node.js, Express.js, strict TypeScript, Mongoose (MongoDB Atlas), and Zod.

---

## Project Overview

This repository provides the Express API backend powering CareSync's role-based healthcare ecosystem (`patient`, `operator` doctor/clinic, `admin`), designed for exact compatibility with the Next.js App Router frontend.

### Current Implementation Status (Server Step 02 of 10)

- **Step 01 (Foundation):** Strict ESM TypeScript (`NodeNext` -> `dist/`), Zod env validation, MongoDB Atlas connection manager, Helmet security headers, exact-origin credentialed CORS, cookie parser, baseline rate limiter, PII-redacting logger, centralized error handling, Zod request validation, server pagination utilities, graceful shutdown, and health endpoints.
- **Step 02 (Authentication & Authorization):**
  - Mongoose `User` model (`users` collection) with unique normalized email index, partial unique `googleId` index, `select: false` password hash, `tokenVersion` revocation claim, and explicit allowlist user serializer (`serializeSafeUser`)
  - Patient & Doctor/Operator registration (`POST /api/auth/register`) enforcing `>= 6` char upper+lower passwords, valid HTTP/HTTPS profile image URLs, and blocking privilege escalation or public admin signups
  - Email/password login (`POST /api/auth/login`) with bcryptjs (`saltRounds = 12`), suspension checks (`403`), and `lastLoginAt` tracking
  - Server-verified Google OAuth login (`POST /api/auth/google`) using `google-auth-library` _(live verification pending external `GOOGLE_CLIENT_ID` configuration)_
  - HttpOnly cookie sessions (`caresync_access`), `GET /api/auth/me` persistence (`Cache-Control: no-store`), `POST /api/auth/logout` with server `tokenVersion` increment
  - Reusable JWT middleware (`authenticate`, `authorize`, `requireApprovedOperator`), auth rate limiting (`429`), Origin/Referer CSRF protection for cookie mutations, and isolated demo user seed script (`npm run seed:demo-users`)

> Profile CRUD, ImgBB uploads, doctor credential verification, slots, appointments, SSLCommerz payments, analytics aggregations, and Gemini AI endpoints are **planned for Server Steps 03–10**.

---

## Technology Stack

- **Runtime & Framework:** Node.js (`>= 20`), Express.js `^5.3.0`, TypeScript `^6.0.3`
- **Database:** MongoDB Atlas via Mongoose `^9.13.6`
- **Auth & Security:** `jsonwebtoken` `^9.0.3`, `bcryptjs` `^3.0.3`, `google-auth-library` `^11.4.1`, Zod `^4.6.7`, Helmet `^9.0.0`, `cors`, `cookie-parser`, `express-rate-limit`
- **Tooling & Testing:** `tsx`, ESLint, Prettier, Vitest `^5.1.2`, Supertest

---

## GitHub Repositories

- **Server Repository:** https://github.com/iRfANhAiDeRABiR/b14-A-010-server
- **Client Repository:** https://github.com/iRfANhAiDeRABiR/b14-A-010-client-

---

## Local Installation

```bash
# 1. Clone the server repository
git clone https://github.com/iRfANhAiDeRABiR/b14-A-010-server.git

# 2. Enter the directory
cd b14-A-010-server

# 3. Install dependencies
npm install

# 4. Create .env from .env.example and set MONGODB_URI & strong JWT_SECRET (>= 32 chars)
cp .env.example .env
# Windows PowerShell: Copy-Item .env.example .env

# 5. Start the development server
npm run dev
```

Local API server URL: **http://localhost:5000**

---

## Available Scripts

| Command                   | Purpose                                                                  |
| ------------------------- | ------------------------------------------------------------------------ |
| `npm run dev`             | Runs development server with `tsx watch src/server.ts`                   |
| `npm run build`           | Compiles production TypeScript to `dist/` via `tsconfig.build.json`      |
| `npm start`               | Starts compiled production server (`node dist/server.js`)                |
| `npm run typecheck`       | Runs strict TypeScript validation (`tsc --noEmit`)                       |
| `npm run lint`            | Runs ESLint across `src/` and `tests/`                                   |
| `npm run lint:fix`        | Auto-fixes ESLint issues                                                 |
| `npm run format`          | Formats codebase with Prettier                                           |
| `npm run format:check`    | Checks Prettier formatting compliance                                    |
| `npm test`                | Executes Vitest + Supertest automated suites                             |
| `npm run seed:demo-users` | Seeds demo accounts into non-production DB when `DEMO_SEED_ENABLED=true` |

---

## Demonstration Seed Script

`src/scripts/seedDemoUsers.ts` creates isolated evaluation accounts strictly when `DEMO_SEED_ENABLED=true`, `NODE_ENV !== 'production'`, and `MONGODB_URI` + `DEMO_*_EMAIL`/`DEMO_*_PASSWORD` variables are configured in your local `.env`.

> **Current Seed Status:** Demo accounts have **not** been seeded into a live database yet because external MongoDB Atlas credentials are not connected in this local workspace. No hardcoded admin credentials or bypasses exist inside the authentication runtime.

---

## Environment Variables

| Variable                                            | Required | Default                 | Description                                                      |
| --------------------------------------------------- | -------- | ----------------------- | ---------------------------------------------------------------- |
| `NODE_ENV`                                          | Yes      | `development`           | `development` \| `test` \| `production`                          |
| `PORT`                                              | No       | `5000`                  | HTTP server port                                                 |
| `MONGODB_URI`                                       | Yes      | —                       | MongoDB Atlas connection URI                                     |
| `CLIENT_URL`                                        | Yes      | `http://localhost:3000` | Primary trusted frontend origin                                  |
| `ALLOWED_ORIGINS`                                   | No       | `CLIENT_URL`            | Comma-separated exact CORS origin allowlist                      |
| `JWT_SECRET`                                        | Yes      | —                       | High-entropy HS256 signing key (`>= 32` characters)              |
| `JWT_EXPIRES_IN`                                    | No       | `7d`                    | JWT access token expiration duration                             |
| `AUTH_COOKIE_NAME`                                  | No       | `caresync_access`       | HttpOnly authentication cookie name                              |
| `AUTH_COOKIE_MAX_AGE_DAYS`                          | No       | `7`                     | Cookie expiration duration in days                               |
| `AUTH_COOKIE_SAMESITE`                              | No       | `lax`                   | `lax` \| `strict` \| `none`                                      |
| `GOOGLE_CLIENT_ID`                                  | Optional | `""`                    | Google OAuth Web Client ID (Google login returns `503` if unset) |
| `DEMO_SEED_ENABLED` / `DEMO_*`                      | Optional | `false`                 | Isolated non-production demo account seeding variables           |
| `IMGBB_API_KEY` / `SSLCOMMERZ_*` / `GEMINI_API_KEY` | Planned  | —                       | Reserved for Steps 03, 07, and 09                                |

---

## Available API Endpoints

| Method | Endpoint             | Access                     | Description                                              |
| ------ | -------------------- | -------------------------- | -------------------------------------------------------- |
| `GET`  | `/`                  | Public                     | Service identity and version                             |
| `GET`  | `/api/health`        | Public                     | Process liveness and live ISO timestamp                  |
| `GET`  | `/api/health/ready`  | Public                     | Database readiness status (`200` / `503`)                |
| `POST` | `/api/auth/register` | Public (Rate-limited)      | Register `patient` or `operator` and set session cookie  |
| `POST` | `/api/auth/login`    | Public (Rate-limited)      | Verify credentials and set HttpOnly session cookie       |
| `POST` | `/api/auth/google`   | Public (Rate-limited)      | Verify Google ID token (`google-auth-library`) & sign in |
| `GET`  | `/api/auth/me`       | Protected (`authenticate`) | Restore authenticated user from verified cookie & DB     |
| `POST` | `/api/auth/logout`   | Cookie + CSRF Guard        | Revoke active session (`tokenVersion`) & clear cookie    |

See **[docs/API_CONTRACT.md](docs/API_CONTRACT.md)** for validation schemas, cookie rules, CSRF design, and upcoming modules.

---

## Testing

```bash
npm test
```

All automated tests run cleanly via Vitest + Supertest with isolated in-memory repositories and mocked Google verification (`google-auth-library`) without requiring external MongoDB or Google OAuth secrets. Live MongoDB Atlas and live Google OAuth integration remain pending external configuration.

---

## Deployment Target

- **Planned Backend Platform:** **Render** (`npm ci && npm run build` -> `npm start`) — **deployment pending** until remaining API modules and production credentials are configured.
