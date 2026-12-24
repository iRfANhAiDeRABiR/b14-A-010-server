# CareSync — Telehealth API Server

Backend REST API for **CareSync — Next-Gen Telehealth & Specialist Care Booking Platform**, built with Node.js, Express.js, strict TypeScript, Mongoose (MongoDB Atlas), and Zod.

---

## Project Overview

This repository provides the Express API backend powering CareSync's role-based healthcare ecosystem (`patient`, `operator` doctor/clinic, `admin`), designed for exact compatibility with the Next.js App Router frontend.

### Current Implementation Status (Server Step 01 of 10)

The **Step 01 Foundation** is complete:

- Strict TypeScript (`NodeNext` ESM) build compiling cleanly to `dist/`
- Validated environment configuration (`src/config/env.ts`) via Zod
- MongoDB Atlas Mongoose connection lifecycle, readiness state, and masked error reporting (`src/config/database.ts`)
- Express v5 application factory (`src/app.ts`) separated cleanly from server startup & graceful shutdown (`src/server.ts`)
- Security headers (`helmet`, `x-powered-by` disabled), exact-origin credentialed CORS (`src/config/cors.ts`), `cookie-parser`, baseline `express-rate-limit`, structured PII-redacting request logger (`src/middlewares/requestLogger.ts`), centralized error normalization (`src/errors/normalizeError.ts`), safe Zod validation (`src/middlewares/validateRequest.ts`), and reusable server pagination utilities (`src/utils/pagination.ts`)
- Working liveness/readiness probes (`GET /`, `GET /api/health`, `GET /api/health/ready`)

> Authentication, role middleware, MongoDB domain models, appointment slot collision guards, SSLCommerz payments, analytics aggregation, and Gemini AI endpoints are **planned for Server Steps 02–10** and are not active yet.

---

## Technology Stack

- **Runtime & Framework:** Node.js (`>= 20`), Express.js `^5.3.0`, TypeScript `^6.0.3`
- **Database:** MongoDB Atlas via Mongoose `^9.13.6`
- **Validation & Security:** Zod `^4.6.7`, Helmet `^9.0.0`, `cors`, `cookie-parser`, `express-rate-limit`, `dotenv`
- **Tooling & Testing:** `tsx`, ESLint, Prettier, Vitest `^5.1.2`, Supertest

---

## GitHub Repositories

- **Server Repository:** https://github.com/iRfANhAiDeRABiR/b14-A-010-server
- **Client Repository:** https://github.com/iRfANhAiDeRABiR/b14-A-010-client-

---

## Planned Features (Server Steps 02–10)

- HttpOnly cookie JWT authentication, Google OAuth verification & role-based route middleware
- Doctor credential onboarding, private verification document review & ImgBB avatar relay
- Compound specialist discovery queries with `.skip()`/`.limit()` pagination & clinic directory
- Consultation slot scheduling with atomic double-booking prevention (`409 Conflict`)
- Patient appointment workflow, digital prescriptions, consultation notes & reviews
- SSLCommerz Sandbox checkout, IPN validation, transaction audit & downloadable PDF receipts
- Operator earnings & admin analytics via MongoDB aggregation pipelines (`$match`, `$group`, `$project`)
- Server-side Google Gemini AI Health Assistant & support ticket management

---

## Local Installation

```bash
# 1. Clone the server repository
git clone https://github.com/iRfANhAiDeRABiR/b14-A-010-server.git

# 2. Enter the directory
cd b14-A-010-server

# 3. Install dependencies
npm install

# 4. Create .env from the safe template and supply your MongoDB Atlas URI
cp .env.example .env
# Windows PowerShell: Copy-Item .env.example .env

# 5. Start the development server
npm run dev
```

Local API server URL: **http://localhost:5000**

---

## Available Scripts

| Command                | Purpose                                                             |
| ---------------------- | ------------------------------------------------------------------- |
| `npm run dev`          | Runs development server with `tsx watch src/server.ts`              |
| `npm run build`        | Compiles production TypeScript to `dist/` via `tsconfig.build.json` |
| `npm start`            | Starts compiled production server (`node dist/server.js`)           |
| `npm run typecheck`    | Runs strict TypeScript validation (`tsc --noEmit`)                  |
| `npm run lint`         | Runs ESLint across `src/` and `tests/`                              |
| `npm run lint:fix`     | Auto-fixes ESLint formatting/import rules                           |
| `npm run format`       | Formats source code with Prettier                                   |
| `npm run format:check` | Checks code formatting compliance                                   |
| `npm test`             | Runs Vitest + Supertest automated test suite                        |
| `npm run test:watch`   | Runs Vitest in interactive watch mode                               |

---

## Environment Variables

| Variable                                                                                | Required | Default                 | Description                                                        |
| --------------------------------------------------------------------------------------- | -------- | ----------------------- | ------------------------------------------------------------------ |
| `NODE_ENV`                                                                              | Yes      | `development`           | `development` \| `test` \| `production`                            |
| `PORT`                                                                                  | No       | `5000`                  | HTTP server port (Render injects `PORT` in production)             |
| `MONGODB_URI`                                                                           | Yes      | —                       | MongoDB Atlas connection string (`mongodb://` or `mongodb+srv://`) |
| `CLIENT_URL`                                                                            | Yes      | `http://localhost:3000` | Primary trusted Next.js client origin                              |
| `ALLOWED_ORIGINS`                                                                       | No       | `CLIENT_URL`            | Comma-separated exact CORS origin allowlist                        |
| `LOG_LEVEL`                                                                             | No       | `info`                  | `debug` \| `info` \| `warn` \| `error`                             |
| `TRUST_PROXY`                                                                           | No       | `false`                 | `false`, `true` (maps cleanly to `1` proxy hop), or `1..10`        |
| `RATE_LIMIT_WINDOW_MS`                                                                  | No       | `900000`                | Baseline rate-limit window duration in ms                          |
| `RATE_LIMIT_MAX`                                                                        | No       | `300`                   | Max baseline requests per IP per window                            |
| `JWT_SECRET` / `GOOGLE_CLIENT_ID` / `IMGBB_API_KEY` / `SSLCOMMERZ_*` / `GEMINI_API_KEY` | Planned  | —                       | Required in future Steps 02–09; leave unset safely in Step 01      |

---

## Project Structure

```text
server/
├── docs/
│   └── API_CONTRACT.md         # Client-aligned API conventions & roadmap
├── src/
│   ├── app.ts                  # Pure Express app factory (Supertest-friendly)
│   ├── server.ts               # Startup, MongoDB connect & graceful shutdown
│   ├── config/                 # Env validation, database, CORS & security middleware
│   ├── constants/              # Domain statuses, error codes & platform limits
│   ├── errors/                 # AppError & centralized error normalization
│   ├── middlewares/            # Error handler, 404, Zod validator & safe request logger
│   ├── modules/
│   │   └── health/             # Root, liveness & readiness module
│   ├── routes/                 # /api root router registration
│   ├── types/                  # API response & pagination types
│   └── utils/                  # catchAsync, sendResponse, pagination & redacting logger
└── tests/                      # Isolated Vitest + Supertest foundation suites
```

---

## Available API Endpoints

| Method | Endpoint            | Response Status | Description                                              |
| ------ | ------------------- | --------------- | -------------------------------------------------------- |
| `GET`  | `/`                 | `200`           | Returns CareSync API service name and version            |
| `GET`  | `/api/health`       | `200`           | Lightweight liveness status and live ISO timestamp       |
| `GET`  | `/api/health/ready` | `200` / `503`   | Database readiness probe (`connected` vs `disconnected`) |

See **[docs/API_CONTRACT.md](docs/API_CONTRACT.md)** for full response structures and the Server Steps 02–10 roadmap.

---

## Testing

```bash
npm test
```

Foundation tests run in isolation via Vitest + Supertest (`tests/setup.ts`) using controlled test doubles for database readiness without connecting to a live MongoDB Atlas cluster.

---

## Deployment Target

- **Planned Backend Platform:** **Render** (`npm ci && npm run build` -> `npm start`) — **deployment pending** until feature modules and Atlas configuration are completed in later steps.
