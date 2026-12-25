# CareSync Server — Assignment 10 (CAT_0001) Compliance Matrix

This document maps every backend requirement from **Programming Hero Assignment 10 (`Assignment-10_CAT_0001.pdf`)** to its implementation and automated test coverage in `caresync-server`.

---

## Mandatory Technical Challenges (4 / 4 Implemented & Tested)

| # | Challenge | Implementation | Verified By |
| --- | --- | --- | --- |
| **01** | **MongoDB Aggregation Pipeline** (`GET /api/analytics/operator` using `$match`, `$group`, `$project` for total revenue, monthly appointment volume, and average patient ratings) | `src/modules/analytics/analytics.service.ts` (5 focused pipelines preventing cross-collection revenue multiplication + `Asia/Dhaka` date bucketing), `analytics.route.ts`, plus `/api/analytics/patient` and `/api/admin/analytics` | `tests/analytics.test.ts`, `tests/e2e-integration.test.ts` |
| **02** | **Slot Collision & Double-Booking Prevention** (Prevent colliding slots and double-booked confirmed/active appointments with clean `409 Conflict`) | `src/modules/slots/slot.model.ts` (partial unique active interval index), `slot.service.ts` (`withDoctorScheduleLock` mutex + overlap rejection `409 SLOT_OVERLAP`), `src/modules/appointments/appointment.model.ts` (partial unique active `slotId` index), `appointment.service.ts` (atomic 10-min hold + `409` conflict guard) | `tests/slots.test.ts`, `tests/appointments.test.ts`, `tests/e2e-integration.test.ts` |
| **03** | **Role-Based Token Middleware** (Protect `/api/appointments`, `/api/slots`, `/api/admin/*` with JWT and return `401` / `403`) | `src/middlewares/authenticate.ts` (HS256 JWT + HttpOnly cookie + live DB `accountStatus` & `tokenVersion` check), `src/middlewares/authorize.ts`, `src/middlewares/requireApprovedOperator.ts`, `src/middlewares/csrfProtection.ts` | `tests/authorization.test.ts`, `tests/login.test.ts`, `tests/e2e-integration.test.ts` |
| **04** | **Compound Query, Pagination & Filtering** (`GET /api/doctors` with multi-field filtering, sorting, and server-side `.skip()` / `.limit()` pagination) | `src/modules/doctors/doctor.service.ts` (single compound `$match` -> `$lookup` -> `$sort` -> `$facet` pipeline with deterministic `_id: 1` tie-breaker), `src/utils/pagination.ts` | `tests/doctors-search.test.ts`, `tests/pagination.test.ts`, `tests/e2e-integration.test.ts` |

---

## Core Functional Modules

| Area | Implemented Endpoints | Primary Files |
| --- | --- | --- |
| **Authentication & Sessions** | `POST /api/auth/{register,login,google,logout}`, `GET /api/auth/me` | `src/modules/auth/*`, `src/modules/users/*`, `src/utils/{jwt,password,authCookie,googleAuth}.ts` |
| **Profiles & ImgBB Avatar Proxy** | `GET/PATCH /api/profile`, `POST /api/profile/avatar` | `src/modules/profile/*`, `src/utils/{imgbb,fileValidation}.ts` |
| **Doctor Onboarding & Admin Verification** | `GET/PUT /api/operator/profile`, `POST /api/operator/documents`, `/api/admin/{users,doctors}*` | `src/modules/operator/*`, `src/modules/admin/*`, `src/utils/privateStorage.ts` |
| **Departments, Clinics & Homepage** | `GET /api/home`, `/api/departments`, `/api/admin/departments*`, `/api/clinics*` | `src/modules/{home,departments,clinics}/*`, `src/scripts/seedCatalog.ts` |
| **Consultation Scheduling** | `/api/slots*`, `/api/doctors/:id/availability*` | `src/modules/slots/*`, `src/utils/dhakaTime.ts` |
| **Appointments & Clinical Workspace** | `/api/appointments*`, `/api/operator/appointments*`, `/api/admin/appointments*` | `src/modules/{appointments,consultations}/*`, `src/utils/prescriptionPdf.ts` |
| **SSLCommerz Payments & Auditing** | `/api/payments/{initiate,success,fail,cancel,ipn,status/:ref,summary,/,/:id,invoice,receipt}`, `/api/payments/sslcommerz/*`, `/api/admin/transactions*` | `src/modules/payments/*`, `src/utils/{sslcommerz,invoicePdf}.ts` |
| **Google Gemini AI Assistant** | `POST /api/ai/chat` (patient-only, emergency red-flag override, strict DB grounding) | `src/modules/ai/*`, `src/utils/gemini.ts` |
| **Reviews & Support Tickets** | `POST /api/appointments/:id/review`, `GET /api/doctors/:id/reviews`, `POST /api/contact`, `/api/admin/tickets*` | `src/modules/{reviews,support}/*` |

---

## Optional Distinction Features (Server Support)

| Feature | Implementation | Verified By |
| --- | --- | --- |
| **Downloadable PDF Consultation Invoice / Receipt** | `GET /api/payments/:paymentId/receipt` via **PDFKit** (`src/utils/invoicePdf.ts`) streaming binary `application/pdf` with appointment details, doctor BMDC registration number, BDT fee breakdown, and verified payment confirmation | `tests/payments-history-receipt.test.ts`, `tests/e2e-integration.test.ts` |
| **Saved Specialists / Wishlist** | `GET/PUT/DELETE /api/saved-specialists*` with unique `{ patientId, doctorId }` index, idempotent operations, and suspended-doctor omission | `tests/wishlist-reviews-support.test.ts`, `tests/e2e-integration.test.ts` |
| **Theme Toggle (Dark/Light)** | Implemented persistently on Next.js client (`next-themes`) | Verified in client repo (`b14-A-010-client-`) |

---

## External Credentials Status (Honest Verification Disclosure)

All backend business logic, security boundaries, PDF binary generation, CORS/CSRF rules, and validation schemas are verified through automated Vitest + Supertest suites with isolated in-memory repositories and mocked external HTTP boundaries. Live end-to-end external connectivity requires supplying production/sandbox credentials in `.env` / Render environment variables:

- `MONGODB_URI` (MongoDB Atlas cluster)
- `GOOGLE_CLIENT_ID` (Google OAuth 2.0 Web Client)
- `IMGBB_API_KEY` (ImgBB public avatar hosting)
- `SSLCOMMERZ_STORE_ID` & `SSLCOMMERZ_STORE_PASSWORD` (SSLCommerz Sandbox)
- `GEMINI_API_KEY` (Google AI Studio / Gemini API)
