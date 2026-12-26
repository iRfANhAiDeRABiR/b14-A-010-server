# CareSync — Telehealth API Server

Backend REST API for **CareSync — Next-Gen Telehealth & Specialist Care Booking Platform**, built with Node.js, Express.js, strict TypeScript, Mongoose (MongoDB Atlas), and Zod.

---

## Project Overview

This repository provides the Express API backend powering CareSync's role-based healthcare ecosystem (`patient`, `operator` doctor/clinic, `admin`), designed for exact compatibility with the Next.js App Router frontend.

### Current Implementation Status (Server Step 10 of 10 — All 12 Commits Complete)

- **Step 01 (Foundation):** Strict ESM TypeScript (`NodeNext` -> `dist/`), Zod env validation, MongoDB Atlas connection manager, Helmet security headers, exact-origin credentialed CORS, cookie parser, baseline rate limiter, PII-redacting logger, centralized error handling, Zod request validation, server pagination utilities, graceful shutdown, and health endpoints.
- **Step 02 (Authentication & Authorization):**
  - Mongoose `User` model (`users` collection) with unique normalized email index, partial unique `googleId` index, `select: false` password hash, `tokenVersion` revocation claim, and explicit allowlist user serializer (`serializeSafeUser`)
  - Patient & Doctor/Operator registration (`POST /api/auth/register`), email/password login (`POST /api/auth/login`), Google OAuth verification (`POST /api/auth/google`), `GET /api/auth/me`, and `POST /api/auth/logout`
  - Reusable JWT middleware (`authenticate`, `authorize`, `requireApprovedOperator`), auth rate limiting (`429`), Origin/Referer CSRF protection, and isolated demo user seed script (`npm run seed:demo-users`)
- **Step 03 (User Profiles, ImgBB Avatar Proxy, Doctor Onboarding & Admin Governance):**
  - Authenticated personal profile retrieval (`GET /api/profile`) and allowlisted editing (`PATCH /api/profile`) supporting Unicode/Bangla names, phone validation, and 800-char bio
  - Server-proxied **ImgBB** profile photo uploads (`POST /api/profile/avatar`) with Multer memory buffering, magic-byte validation (JPEG/PNG/WebP), 5 MB limit (`413`), and zero client-side key exposure _(live ImgBB uploads pending external `IMGBB_API_KEY`)_
  - Mongoose `DoctorProfile` (`doctor_profiles`) and private `VerificationDocument` (`verification_documents`) schemas with hidden `storageKey`
  - Operator credential onboarding (`GET /api/operator/profile`, `POST /api/operator/documents`, `PUT /api/operator/profile`) storing private medical licenses/certificates on isolated disk storage (`PRIVATE_UPLOAD_DIR`, never ImgBB), validating document ownership and unique BMDC registration numbers (`409`), and supporting rejected application resubmission
  - Administrator user governance (`GET /api/admin/users`, `GET /api/admin/users/:userId`, `PATCH /api/admin/users/:userId/role`, `PATCH /api/admin/users/:userId/status`) with summary counts, self-demotion/self-suspension guards (`403`), last active admin protection (`409`), required suspension reasons, and immediate session invalidation (`tokenVersion` increment)
  - Administrator doctor verification (`GET /api/admin/doctors`, `GET /api/admin/doctors/:doctorId`, `GET /api/admin/doctors/:doctorId/documents/:documentId`, `PATCH /api/admin/doctors/:doctorId/{approve,reject,verify}`) with secure private binary streaming (`nosniff`, `Cache-Control: private, no-store`) and independent verification badges
- **Step 04 (Departments, Clinics, Compound Doctor Search — Challenge 04 & Catalog Seeding):**
  - Mongoose `Department` (`departments`) and `Clinic` (`clinics`) models plus compound MongoDB indexes on `DoctorProfile`
  - Public departments (`GET /api/departments`) with live eligible `doctorCount` and full Admin Department CRUD (`/api/admin/departments*`) with uniqueness checks (`409`) and in-use deletion protection (`409 DEPARTMENT_IN_USE`)
  - Public clinics directory (`GET /api/clinics`, `GET /api/clinics/:clinicId`) with search, location, department, category filters, pagination, and strict clinic-affiliation `doctorCount`
  - Public specialist discovery (`GET /api/doctors`, `/api/doctors/featured`, `/api/doctors/suggestions`, `/api/doctors/locations`, `/api/doctors/:doctorId`, `/api/doctors/:doctorId/related`) implementing single compound query filtering, deterministic `_id: 1` tie-breaker sorting, server-side pagination, strict eligibility filtering, and privacy-safe projection
  - Aggregated homepage overview (`GET /api/home`) and idempotent catalog seeder (`npm run seed:catalog`)
- **Step 05 (Doctor Scheduling & Overlapping Slot Prevention — Challenge 02):**
  - Mongoose `ConsultationSlot` (`consultation_slots`) model with partial unique active-interval index and range/availability indexes
  - Asia/Dhaka (`UTC+06:00`) date/time parser & UTC ISO-8601 storage (`src/utils/dhakaTime.ts`)
  - Approved-operator schedule CRUD (`/api/slots`, `/api/slots/summary`, `/api/slots/:slotId`) with server-derived doctor/clinic identity, per-doctor atomic concurrency lock + MongoDB transaction wrapper, exact duplicate (`409 SLOT_ALREADY_EXISTS`) and cross-mode overlap (`409 SLOT_OVERLAP`) rejection, adjacent back-to-back support, and booked/held edit/delete guards
  - Public doctor availability endpoints (`GET /api/doctors/:doctorId/availability`, `/:slotId`, `/availability-summary`)
- **Step 06 (Appointment Booking & Consultation Management — Commits 06–07):**
  - Mongoose `Appointment` (`appointments`), `Prescription` (`prescriptions`), and `ConsultationNoteAttachment` (`consultation_note_attachments`) models with partial unique active-slot and patient-scoped `Idempotency-Key` indexes
  - Patient reservation booking (`POST /api/appointments`), atomic 10-minute slot holds, lazy compare-and-set expiry cleanup, cancellation & slot release (`PATCH /api/appointments/:id/cancel`), patient list with segmented `counts`, online meeting room access, and privacy-stripped Admin Appointment Monitoring (`/api/admin/appointments*`)
  - Operator patient queue & day summary (`/api/operator/appointments*`), optimistic-versioned attendance and consultation progress transitions (`Pending -> In-Progress -> Completed`), single-issue digital prescriptions with PDFKit binary downloads (`/api/appointments/:id/prescription/download`), and private-storage consultation notes & attachments with `doctor_draft` / `patient_visible` isolation
- **Step 07 (SSLCommerz Sandbox Payments & Official PDF Receipts — Commits 08–09):**
  - Mongoose `Payment` (`payments`) model with hidden `valId`/`bankTranId`, sparse unique `invoiceNumber`, and patient-scoped `Idempotency-Key` index
  - SSLCommerz v4 checkout initiation (`POST /api/payments/initiate`), server-to-server Validation API verification (`src/utils/sslcommerz.ts`), idempotent `success`/`fail`/`cancel`/`ipn` handlers with dedicated CORS/CSRF callback handling, late-payment `REQUIRES_RECONCILIATION` protection, and verified status endpoint (`GET /api/payments/status/:reference`)
  - Patient financial summary (`GET /api/payments/summary`), paginated payment history (`GET /api/payments`), immutable consultation invoices (`GET /api/payments/:id/invoice`), authentic PDFKit consultation receipts (`GET /api/payments/:id/receipt`), and Admin Transaction Auditing (`/api/admin/transactions*`)
- **Step 08 (MongoDB Aggregation & Role-Based Analytics — Challenge 01):**
  - Mongoose `Review` (`reviews`) model and focused MongoDB aggregation pipelines (`$match`, `$group`, `$sort`, `$project`) with `Asia/Dhaka` date-part bucketing
  - Operator earnings & feedback analytics (`GET /api/analytics/operator`) running 5 separate focused pipelines preventing revenue multiplication across joins, plus period-over-period comparisons
  - Patient dashboard overview (`GET /api/analytics/patient`) and Admin platform-wide BI analytics (`GET /api/admin/analytics`)
- **Step 09 (Gemini AI Health Assistant, Saved Specialists, Patient Reviews & Support Tickets — Commit 11):**
  - Patient-only **Google Gemini AI Health Assistant** (`POST /api/ai/chat`) using server-only `GEMINI_API_KEY` + `GEMINI_MODEL`, deterministic emergency red-flag override (999 / 16263, suppressing routine booking suggestions), and strict database grounding of recommended departments & verified doctors
  - Patient **Saved Specialists / Wishlist** (`GET/PUT/DELETE /api/saved-specialists*`) with unique `{ patientId, doctorId }` index, idempotent mutations, and automatic omission of suspended doctors
  - **Verified Patient Reviews** (`POST /api/appointments/:appointmentId/review`, `GET /api/doctors/:doctorId/reviews`) enforcing completed-only single submission per appointment, anonymized display names, automatic `DoctorProfile` rating recomputation, and public paginated distribution
  - **Public Contact Form & Admin Support Tickets** (`POST /api/contact`, `/api/admin/tickets*`) with rate limiting, `Idempotency-Key` deduplication, minimal public ticket response, canonical status governance, and live cross-module wiring into `/api/home` and `/api/analytics/*`
- **Step 10 (Final Integration, Contract Verification & Render Deployment Preparation — Commit 12):**
  - SSLCommerz callback alias parity (`/api/payments/sslcommerz/{success,fail,cancel,ipn}` alongside `/api/payments/{success,fail,cancel,ipn}`) with matching CORS & CSRF exemptions
  - End-to-end cross-module integration & production security test suite (`tests/e2e-integration.test.ts`)
  - Render deployment blueprint (`render.yaml`), full production operations guide (`docs/DEPLOYMENT.md`), and Assignment 10 compliance matrix (`docs/ASSIGNMENT_COMPLIANCE.md`)
  - Compiled ESM production build (`dist/server.js`) verification ready for Render deployment

---

## Documentation Index

- **[docs/API_CONTRACT.md](docs/API_CONTRACT.md)** — Complete REST API specification, schemas, cookie & CSRF policies
- **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** — MongoDB Atlas, Render, Vercel proxy & external provider setup guide
- **[docs/ASSIGNMENT_COMPLIANCE.md](docs/ASSIGNMENT_COMPLIANCE.md)** — Full Assignment 10 (CAT_0001) requirement & 4 Technical Challenges mapping
- **[render.yaml](render.yaml)** — Render Web Service Blueprint (`npm ci && npm run build` -> `npm start`)

---

## Technology Stack

- **Runtime & Framework:** Node.js (`>= 20`), Express.js `^5.3.0`, TypeScript `^6.0.3`
- **Database:** MongoDB Atlas via Mongoose `^9.13.6`
- **Auth, Uploads & Security:** `jsonwebtoken` `^9.0.3`, `bcryptjs` `^3.0.3`, `google-auth-library` `^11.4.1`, `multer` `^2.5.0`, Zod `^4.6.7`, Helmet `^9.0.0`, `cors`, `cookie-parser`, `express-rate-limit`
- **Tooling & Testing:** `tsx`, ESLint, Prettier, Vitest `^5.1.2`, Supertest

---

## Live Deployment & Demo Credentials

- **Live Client Application (Vercel):** https://b14-a-010-client.vercel.app
- **Live Backend API (Render):** https://b14-a-010-server.onrender.com
- **Readiness Endpoint:** https://b14-a-010-server.onrender.com/api/health/ready

| Role                  | Email                  | Password       |
| --------------------- | ---------------------- | -------------- |
| **Administrator**     | `admin@caresync.com`   | `Admin@1234`   |
| **Doctor / Operator** | `doctor@caresync.com`  | `Doctor@1234`  |
| **Patient**           | `patient@caresync.com` | `Patient@1234` |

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
| `npm run seed:catalog`    | Idempotently seeds departments, clinics, and showcase doctors            |

---

## Environment Variables

| Variable                                            | Required | Default                             | Description                                                          |
| --------------------------------------------------- | -------- | ----------------------------------- | -------------------------------------------------------------------- |
| `NODE_ENV`                                          | Yes      | `development`                       | `development` \| `test` \| `production`                              |
| `PORT`                                              | No       | `5000`                              | HTTP server port                                                     |
| `MONGODB_URI`                                       | Yes      | —                                   | MongoDB Atlas connection URI                                         |
| `CLIENT_URL`                                        | Yes      | `http://localhost:3000`             | Primary trusted frontend origin                                      |
| `ALLOWED_ORIGINS`                                   | No       | `CLIENT_URL`                        | Comma-separated exact CORS origin allowlist                          |
| `JWT_SECRET`                                        | Yes      | —                                   | High-entropy HS256 signing key (`>= 32` characters)                  |
| `JWT_EXPIRES_IN`                                    | No       | `7d`                                | JWT access token expiration duration                                 |
| `AUTH_COOKIE_NAME`                                  | No       | `caresync_access`                   | HttpOnly authentication cookie name                                  |
| `AUTH_COOKIE_MAX_AGE_DAYS`                          | No       | `7`                                 | Cookie expiration duration in days                                   |
| `AUTH_COOKIE_SAMESITE`                              | No       | `lax`                               | `lax` \| `strict` \| `none`                                          |
| `GOOGLE_CLIENT_ID`                                  | Optional | `""`                                | Google OAuth Web Client ID (Google login returns `503` if unset)     |
| `IMGBB_API_KEY`                                     | Optional | `""`                                | Server-only ImgBB API key for public avatar uploads (`503` if unset) |
| `PRIVATE_UPLOAD_DIR`                                | Optional | `storage/private-credentials`       | Local directory for private doctor verification documents            |
| `DEMO_SEED_ENABLED` / `DEMO_*`                      | Optional | `false`                             | Isolated non-production demo account seeding variables               |
| `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWORD` | Optional | `""`                                | Server-only SSLCommerz sandbox/live credentials (`503` if unset)     |
| `SSLCOMMERZ_IS_LIVE`                                | Optional | `false`                             | `false` (`sandbox.sslcommerz.com`) \| `true` (`securepay...`)        |
| `OPENROUTER_API_KEY`                                | Optional | `""`                                | Server-only OpenRouter API key (primary AI assistant provider)       |
| `OPENROUTER_MODEL`                                  | Optional | `nvidia/nemotron-3.5-super-vl:free` | OpenRouter model slug for AI Health Assistant                        |
| `GEMINI_API_KEY`                                    | Optional | `""`                                | Server-only Google Gemini API key (fallback if OpenRouter is unset)  |
| `GEMINI_MODEL`                                      | Optional | `gemini-2.5-flash`                  | Gemini model identifier for AI Health Assistant fallback             |

---

## Available API Endpoints

| Method                   | Endpoint                                                  | Access                           | Description                                                  |
| ------------------------ | --------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------ |
| `GET`                    | `/`                                                       | Public                           | Service identity and version                                 |
| `GET`                    | `/api/health`                                             | Public                           | Process liveness and live ISO timestamp                      |
| `GET`                    | `/api/health/ready`                                       | Public                           | Database readiness status (`200` / `503`)                    |
| `POST`                   | `/api/auth/register`                                      | Public (Rate-limited)            | Register `patient` or `operator` and set session cookie      |
| `POST`                   | `/api/auth/login`                                         | Public (Rate-limited)            | Verify credentials and set HttpOnly session cookie           |
| `POST`                   | `/api/auth/google`                                        | Public (Rate-limited)            | Verify Google ID token (`google-auth-library`) & sign in     |
| `GET`                    | `/api/auth/me`                                            | Protected (`authenticate`)       | Restore authenticated user from verified cookie & DB         |
| `POST`                   | `/api/auth/logout`                                        | Cookie + CSRF Guard              | Revoke active session (`tokenVersion`) & clear cookie        |
| `GET`                    | `/api/profile`                                            | Protected (`authenticate`)       | Retrieve authenticated user profile                          |
| `PATCH`                  | `/api/profile`                                            | Protected (`authenticate`)       | Update allowlisted profile fields (`name`, `phone`, `bio`)   |
| `POST`                   | `/api/profile/avatar`                                     | Protected (`authenticate`)       | Validate & proxy avatar image upload to ImgBB                |
| `GET`                    | `/api/operator/profile`                                   | Protected (`operator`)           | Fetch submitted professional profile (`404` if none)         |
| `POST`                   | `/api/operator/documents`                                 | Protected (`operator`)           | Upload private verification credential (PDF/JPEG/PNG)        |
| `PUT`                    | `/api/operator/profile`                                   | Protected (`operator`)           | Submit or resubmit doctor verification application           |
| `GET`                    | `/api/admin/users`                                        | Protected (`admin`)              | Paginated user directory with filters & summary counts       |
| `GET`                    | `/api/admin/users/:userId`                                | Protected (`admin`)              | Inspect user details & linked professional summary           |
| `PATCH`                  | `/api/admin/users/:userId/role`                           | Protected (`admin`)              | Update user role with last-admin guard & session bump        |
| `PATCH`                  | `/api/admin/users/:userId/status`                         | Protected (`admin`)              | Suspend (with reason) or reactivate user account             |
| `GET`                    | `/api/admin/doctors`                                      | Protected (`admin`)              | Paginated doctor applications with filters & summary         |
| `GET`                    | `/api/admin/doctors/:doctorId`                            | Protected (`admin`)              | Full doctor application dossier & credential metadata        |
| `GET`                    | `/api/admin/doctors/:doctorId/documents/:documentId`      | Protected (`admin`)              | Stream private verification document safely (`nosniff`)      |
| `PATCH`                  | `/api/admin/doctors/:doctorId/approve`                    | Protected (`admin`)              | Approve doctor application (`reviewedChecklist: true`)       |
| `PATCH`                  | `/api/admin/doctors/:doctorId/reject`                     | Protected (`admin`)              | Reject doctor application with mandatory feedback reason     |
| `PATCH`                  | `/api/admin/doctors/:doctorId/verify`                     | Protected (`admin`)              | Grant or revoke specialist verification badge                |
| `GET`                    | `/api/home`                                               | Public                           | Aggregated homepage metrics, featured doctors & depts        |
| `GET`                    | `/api/departments`                                        | Public                           | Active medical departments with live specialist counts       |
| `GET/POST/PATCH/DELETE`  | `/api/admin/departments*`                                 | Protected (`admin`)              | Manage medical departments with in-use delete protection     |
| `GET`                    | `/api/clinics` & `/api/clinics/:clinicId`                 | Public                           | Filtered paginated clinics directory & clinic details        |
| `GET`                    | `/api/doctors`                                            | Public                           | Compound filtered, sorted, paginated specialists (Ch. 4)     |
| `GET`                    | `/api/doctors/{featured,suggestions,locations}`           | Public                           | Featured doctors, search autocomplete & active cities        |
| `GET`                    | `/api/doctors/:doctorId` & `/:doctorId/related`           | Public                           | Public specialist profile & related department doctors       |
| `GET`                    | `/api/doctors/:doctorId/availability*`                    | Public                           | Daily slots, single slot & monthly availability summary      |
| `GET/POST/PATCH/DELETE`  | `/api/slots` & `/api/slots/{summary,:slotId}`             | Protected (`approved op`)        | Doctor schedule CRUD with atomic overlap prevention (Ch.2)   |
| `GET/POST/PATCH`         | `/api/appointments*`                                      | Protected (`patient`/shared)     | Atomic booking, cancellation, meeting, prescription & notes  |
| `GET/PATCH/POST/PUT/DEL` | `/api/operator/appointments*`                             | Protected (`approved op`)        | Patient queue, attendance, progress, Rx & private notes      |
| `GET`                    | `/api/admin/appointments*`                                | Protected (`admin`)              | Privacy-safe global appointment monitoring & timelines       |
| `POST`                   | `/api/payments/{initiate,success,fail,cancel,ipn}`        | Patient / SSLCommerz             | SSLCommerz checkout initiation, callbacks & IPN validation   |
| `GET`                    | `/api/payments/{summary,status/:ref,:id,invoice,receipt}` | Protected (`patient`/`admin`)    | Payment history, immutable invoice & PDFKit receipt stream   |
| `GET`                    | `/api/admin/transactions*`                                | Protected (`admin`)              | Financial transaction ledger & verified revenue auditing     |
| `GET`                    | `/api/analytics/{operator,patient}`                       | Protected (`operator`/`patient`) | MongoDB aggregation pipelines (`$match`/`$group`/`$project`) |
| `GET`                    | `/api/admin/analytics`                                    | Protected (`admin`)              | Platform-wide revenue, booking, specialty & user analytics   |
| `POST`                   | `/api/ai/chat`                                            | Protected (`patient`)            | Gemini AI assistant with emergency override & DB grounding   |
| `GET/PUT/DELETE`         | `/api/saved-specialists` & `/:doctorId`                   | Protected (`patient`)            | Idempotent patient saved specialists wishlist                |
| `POST`                   | `/api/appointments/:appointmentId/review`                 | Protected (`patient`)            | Completed-only consultation review & doctor rating update    |
| `GET`                    | `/api/doctors/:doctorId/reviews`                          | Public                           | Paginated doctor reviews with 1–5 star distribution summary  |
| `POST`                   | `/api/contact`                                            | Public (Rate-limited)            | Guest/authenticated support ticket submission (`201`)        |
| `GET/PATCH`              | `/api/admin/tickets` & `/:ticketId{/status}`              | Protected (`admin`)              | Support ticket monitoring, history & status management       |

See **[docs/API_CONTRACT.md](docs/API_CONTRACT.md)** for validation schemas, cookie rules, CSRF design, and upcoming modules.

---

## Testing

```bash
npm test
```

All 25 automated test suites (86 tests) run cleanly via Vitest + Supertest with isolated in-memory repositories, temporary private storage directories (cleaned up automatically), and mocked external provider boundaries without requiring external secrets.

---

## Deployment

- **Live Backend API (Render):** https://b14-a-010-server.onrender.com via [render.yaml](render.yaml) (`npm install && npm run build` -> `npm start`, health check `/api/health`)
- **Live Frontend Proxy (Vercel):** https://b14-a-010-client.vercel.app (`API_ORIGIN=https://b14-a-010-server.onrender.com`)
- **Database & Providers:** MongoDB Atlas (`caresync`), SSLCommerz Sandbox, OpenRouter AI (`nvidia/nemotron-3.5-super-vl:free`) with Gemini fallback, Google OAuth, and ImgBB server-side avatar uploads — see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
