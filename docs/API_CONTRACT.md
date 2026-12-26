# CareSync Backend API Contract (Server Step 08 — MongoDB Aggregation & Analytics)

> **Alignment:** Synchronized directly with the existing Next.js client (`C:\PH\A10\client\docs\{operator-analytics,patient-dashboard,admin-management}-api-contract.md`).
> Endpoints marked **Implemented** are active now; remaining domain modules are **Planned** for Server Steps 09–10.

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
- **CSRF Protection (`src/middlewares/csrfProtection.ts`):** Cookie-authenticated state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) verify Fetch metadata (`Sec-Fetch-Site !== 'cross-site'`) and require trusted `Origin` or `Referer` headers matching `ALLOWED_ORIGINS`.
- **Session Invalidation (`tokenVersion`):** Issuing JWTs embeds `{ sub, role, tokenVersion }` signed with `HS256` (`JWT_SECRET`). Every `authenticate` check validates DB existence, checks `user.tokenVersion === jwt.tokenVersion`, confirms `accountStatus !== 'suspended'`, and reads the live DB role. Logout, admin role changes, and account suspensions increment `tokenVersion` to immediately revoke existing cookies.

---

## 02. Response, Error & Pagination Envelopes

### Success Response (with optional `meta` & `summary`)
```json
{
  "success": true,
  "message": "Platform users retrieved successfully.",
  "data": [],
  "meta": {
    "page": 1,
    "limit": 10,
    "total": 3,
    "totalPages": 1,
    "hasNextPage": false,
    "hasPrevPage": false
  },
  "summary": {
    "totalUsers": 3,
    "patientCount": 1,
    "operatorCount": 1,
    "adminCount": 1,
    "suspendedCount": 0
  }
}
```

### Error Response (`src/middlewares/errorHandler.ts`)
```json
{
  "success": false,
  "message": "A specialist profile with this medical registration number already exists.",
  "code": "REGISTRATION_NUMBER_EXISTS"
}
```

### Shared Domain Values (`src/constants/app.constants.ts`)
- **Roles (`UserRole`):** `"patient"` | `"operator"` | `"admin"`
- **Account Statuses:** `"active"` | `"suspended"` | `"pending"`
- **Operator Application Status (`professionalApplicationStatus`):** `"not-submitted"` | `"pending"` | `"approved"` | `"rejected"`
- **Serialized Operator `verificationStatus`:** `"Pending"` | `"Approved"` | `"Rejected"` | `"Verified"` | `"Suspended"`
- **Verification Document Categories:** `"medical_license"` | `"professional_certificate"` | `"degree_certificate"` | `"other_credential"`

---

## 03. Authentication Endpoints (Implemented — Server Step 02)

| Method | Endpoint             | Access                     | Purpose                                                  |
| ------ | -------------------- | -------------------------- | -------------------------------------------------------- |
| `POST` | `/api/auth/register` | Public (Rate-limited)      | Patient/Operator registration (blocks admin escalation)  |
| `POST` | `/api/auth/login`    | Public (Rate-limited)      | Email/password login (`bcryptjs`, sets HttpOnly cookie)  |
| `POST` | `/api/auth/google`   | Public (Rate-limited)      | Server-verified Google ID token login                    |
| `GET`  | `/api/auth/me`       | Protected (`authenticate`) | Session restoration from live MongoDB user               |
| `POST` | `/api/auth/logout`   | Cookie + CSRF Guard        | Increments `tokenVersion` and clears session cookie      |

---

## 04. User Profile & ImgBB Avatar Proxy Endpoints (Implemented — Server Step 03)

### 1. `GET /api/profile`
- **Auth:** `authenticate` (any active authenticated role).
- **Response (`200 OK`):** Returns `UserProfileDto` (`id`, `name`, `email`, `profileImage`, `phone`, `bio`, `role`, `accountStatus`, `verificationStatus?`, `createdAt`, `updatedAt`).

### 2. `PATCH /api/profile`
- **Auth:** `authenticate`
- **Body:** `{ name, phone, bio }` (strict editable allowlist; `role`, `email`, `accountStatus`, `isVerified` ignored).
  - `name`: 2–80 chars (supports Unicode/Bangla).
  - `phone`: optional valid phone format (up to 24 chars).
  - `bio`: optional up to 800 chars.
- **Response (`200 OK`):** Updated `UserProfileDto`.

### 3. `POST /api/profile/avatar`
- **Auth:** `authenticate`
- **Content-Type:** `multipart/form-data`, file field name: **`avatar`** (max `5 MB`, JPEG/PNG/WebP).
- **Security:** Validates binary magic bytes (`FF D8 FF`, PNG header, `RIFF....WEBP`) and extension consistency before proxying to ImgBB (`https://api.imgbb.com/1/upload`) using server-only `IMGBB_API_KEY`.
- **Response (`200 OK`):** `{ success: true, message, data: { profileImage, user } }`.
- **Errors:** `400 VALIDATION_ERROR` (spoofed/invalid image), `413 PAYLOAD_TOO_LARGE` (>5 MB), `502` (ImgBB upstream error), `503` (`IMGBB_API_KEY` not configured).

---

## 05. Operator Onboarding & Private Medical Credentials (Implemented — Server Step 03)

> **Security Rule:** Private medical licenses and certificates are **NEVER** uploaded to ImgBB. They are stored in isolated private disk storage (`PRIVATE_UPLOAD_DIR`) indexed by random UUID `storageKey` (excluded via `select: false` and `toJSON`), accessible only to authenticated administrators via `/api/admin/doctors/:doctorId/documents/:documentId`.

### 1. `GET /api/operator/profile`
- **Auth:** `authenticate`, `authorize('operator')`
- **Response:** `200 OK` with `OperatorProfileDto`, or `404 NOT_FOUND` if the operator has not yet submitted a professional profile.

### 2. `POST /api/operator/documents`
- **Auth:** `authenticate`, `authorize('operator')`
- **Content-Type:** `multipart/form-data`, file field name: **`document`** (max `10 MB`, PDF/JPEG/PNG) + field **`category`**.
- **Security:** Verifies binary magic bytes (`%PDF-`, JPEG, PNG), sanitizes filename, writes to private storage, returns `201 Created` with `UploadedVerificationDocumentDto` (strictly omitting `storageKey`).
- **Errors:** `400 VALIDATION_ERROR`, `413 PAYLOAD_TOO_LARGE`, `415 UNSUPPORTED_DOCUMENT_TYPE`.

### 3. `PUT /api/operator/profile`
- **Auth:** `authenticate`, `authorize('operator')`
- **Body:** `professionalTitle`, `departmentId`, `specialization`, `qualifications[]`, `experience`, `registrationNumber`, `biography`, `medicalConditions[]`, `clinicId?`, `clinicRequestName?`, `clinicAddress?`, `city`, `consultationFee`, `consultationModes[]`, `documentIds[]`.
- **Behavior:**
  - Verifies every `documentId` belongs to the authenticated operator.
  - Enforces unique case-insensitive `registrationNumber` (`409 REGISTRATION_NUMBER_EXISTS`).
  - Forces `applicationStatus = "pending"` and `isVerified = false` server-side regardless of client payload.
  - Supports resubmission of rejected applications (`resubmittedAt`, clears `rejectionReason`, records `previousDecision`), and synchronizes `User.professionalApplicationStatus`.
- **Response (`200 OK`):** `OperatorProfileDto`.

---

## 06. Admin Governance Endpoints (Implemented — Server Step 03)

All `/api/admin/*` endpoints require `authenticate` and `authorize('admin')`.

### User Governance
| Method  | Endpoint                        | Purpose & Guardrails                                                                 |
| ------- | ------------------------------- | ------------------------------------------------------------------------------------ |
| `GET`   | `/api/admin/users`              | Paginated user list (`page`, `limit`, `sort`, `search`, `role`, `status`) + `summary` |
| `GET`   | `/api/admin/users/:userId`      | Detailed user inspection (`AdminUserDetailsDto`) with linked doctor summary           |
| `PATCH` | `/api/admin/users/:userId/role` | Change role (`patient`/`operator`/`admin`); blocks self-demotion (`403`) and last active admin (`409 LAST_ADMIN_PROTECTED`); bumps `tokenVersion` |
| `PATCH` | `/api/admin/users/:userId/status` | Suspend (`reason` required, 5–500 chars) or reactivate; blocks self-suspension (`403`) and last active admin (`409 LAST_ADMIN_PROTECTED`); bumps `tokenVersion` |

### Doctor Application Review & Credential Verification
| Method  | Endpoint                                           | Purpose & Guardrails                                                                     |
| ------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET`   | `/api/admin/doctors`                               | Paginated applications (`applicationStatus`, `search`, `departmentId`, `isVerified`, `accountStatus`, `sort`) + `summary` |
| `GET`   | `/api/admin/doctors/:doctorId`                     | Full review dossier (`DoctorReviewDetailsDto`) including attached credential metadata     |
| `GET`   | `/api/admin/doctors/:doctorId/documents/:documentId` | Streams private binary credential with `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, and validated safe MIME (`application/pdf`, `image/jpeg`, `image/png`) |
| `PATCH` | `/api/admin/doctors/:doctorId/approve`             | Requires `{ reviewedChecklist: true }`; returns `409` if already approved; syncs `User`  |
| `PATCH` | `/api/admin/doctors/:doctorId/reject`              | Requires `{ reason }` (10–1000 chars); sets `rejected`, clears `isVerified`, syncs `User` |
| `PATCH` | `/api/admin/doctors/:doctorId/verify`              | Toggles independent `isVerified` badge; enabling requires `approved` + `active` (`409`)  |

---

## 07. Public Discovery, Departments, Clinics & Compound Doctor Search (Implemented — Server Step 04)

### Homepage Aggregated Overview
- `GET /api/home` — Returns `{ metrics, testimonials, featuredDoctors, departments }`. Enforces `satisfactionPercentage: null` and `averageRating: null` whenever `ratingCount === 0`.

### Medical Departments
- `GET /api/departments` — Active departments (`isActive: true`), sorted alphabetically, annotated with live eligible `doctorCount`.
- `GET /api/admin/departments` — Protected (`admin`); filters by `search`, `isActive`, `sort` (`name_asc | newest`) and returns `summary` (`totalDepartments`, `activeDepartments`, `inactiveDepartments`, `assignedDoctorsCount`).
- `POST /api/admin/departments` — Protected (`admin`); validates unique `name` & lowercase hyphen `slug` (`409 DUPLICATE_RESOURCE`).
- `PATCH /api/admin/departments/:departmentId` — Protected (`admin`); partial update with uniqueness collision checks (`409`).
- `DELETE /api/admin/departments/:departmentId` — Protected (`admin`); blocks deletion with `409 DEPARTMENT_IN_USE` when any specialist profile references the department.

### Clinics Directory
- `GET /api/clinics` — Filtered (`search`, `location`, `department`, `category`) and paginated (`page`, `limit` up to 24); computes `doctorCount` strictly by affiliated `clinicId` / `additionalClinicIds` (never city-matching).
- `GET /api/clinics/:clinicId` — Retrieves single active clinic by ObjectId or slug (`404` if missing/inactive).

### Specialist Catalog & Compound Search (Mandatory Technical Challenge 04)
- `GET /api/doctors` — Single compound query combining `search`, `condition`, `department` (name/slug/id), `location`, `clinicId` (exact match), `excludeId`, `minFee`, `maxFee` (`400` if `minFee > maxFee`), `mode` (`Online | In-Person`), `minRating` (omitting includes 0-review doctors), deterministic sorting (`rating`, `fee_asc`, `fee_desc`, `experience_desc`, `reviews_desc` with `_id: 1` tie-breaker), and server-side pagination (`page`, `limit` 1..48). Strictly excludes pending/rejected/suspended doctors and strips all private fields (`email`, private `phone`, `storageKey`, `rejectionReason`).
- `GET /api/doctors/featured?limit=4` — Verified eligible specialists ordered by rating/review volume.
- `GET /api/doctors/suggestions?search=card&limit=6` — Grouped autocomplete suggestions (`{ departments, doctors, conditions }`).
- `GET /api/doctors/locations` — Distinct sorted active cities of eligible specialists.
- `GET /api/doctors/:doctorId` — Full public `DoctorDetailDto` (`404` for unknown/pending/rejected/suspended specialists).
- `GET /api/doctors/:doctorId/related?limit=4` — Eligible same-department specialists (preferring same city), excluding `:doctorId`.

### Idempotent Catalog Seeding (`npm run seed:catalog`)
- `src/scripts/seedCatalog.ts` idempotently seeds 8 medical departments (including all 6 required specialties), 5 Bangladesh clinics across Dhaka/Chattogram/Sylhet, and 7 approved verified showcase specialists; refuses to execute in `NODE_ENV=production` unless `DEMO_SEED_ENABLED=true`.

---

## 08. Doctor Scheduling & Public Availability (Implemented — Server Step 05 — Challenge 02)

### Operator Schedule Management (`/api/slots*`)
All routes require `authenticate`, `authorize('operator')`, and `requireApprovedOperator`. `doctorId`, `doctorName`, `clinicId`, `clinicName`, and `clinicAddress` are injected strictly from the verified database profile (never trusted from request payloads).

- `GET /api/slots` — Range/date filtered (`date`, `dateFrom`, `dateTo` evaluated in `Asia/Dhaka`), `consultationMode`, `status`, sorted (`earliest | latest | fee_asc | fee_desc`), and paginated (`limit` up to 200 for calendar views).
- `GET /api/slots/summary` — Optional `dateFrom`/`dateTo`; returns `{ todaySlots, availableSlots, bookedSlots, upcomingConsultations, heldSlots }`.
- `GET /api/slots/:slotId` — Owner-verified slot retrieval (`403` across doctors).
- `POST /api/slots` — Converts `Asia/Dhaka` (`UTC+06:00`) `date` + `startTime`–`endTime` into UTC ISO-8601; validates future time, same-day bounds, duration (10–240 min), fee, and supported doctor mode. Executes inside per-doctor serialized concurrency lock + MongoDB transaction + unique partial index:
  - Exact duplicate -> `409 SLOT_ALREADY_EXISTS`
  - Partial/contained/enclosing overlap across ALL modes -> `409 SLOT_OVERLAP`
  - Adjacent back-to-back slots (`10:00–10:30` + `10:30–11:00`) -> Allowed (`201`)
- `PATCH /api/slots/:slotId` — Owner-verified; excludes `:slotId` from overlap check; rejects `booked` (`409 SLOT_ALREADY_BOOKED`) and `held` (`409 SLOT_ON_HOLD`).
- `DELETE /api/slots/:slotId` — Owner-verified; deletes `available` slots only (`409 SLOT_ALREADY_BOOKED` / `SLOT_ON_HOLD` otherwise).

### Public Doctor Availability (`/api/doctors/:doctorId/availability*`)
- `GET /api/doctors/:doctorId/availability?date=YYYY-MM-DD&mode=Online` — Returns public `AppointmentSlot[]` (past slots marked `'expired'`, active holds `'unavailable'`, expired holds `'available'`) plus `meta: { date, timezone: "Asia/Dhaka", nextAvailableDate }`.
- `GET /api/doctors/:doctorId/availability/:slotId` — Returns single public `AppointmentSlot` (`404` if cancelled/unowned).
- `GET /api/doctors/:doctorId/availability-summary?month=YYYY-MM&mode=Online` — Returns `{ month, availableDates, unavailableDates }` without N+1 queries.

---

## 09. Appointments, Patient Queue, Prescriptions & Notes (Implemented — Server Step 06, Commits 06–07)

### Patient Appointment Booking & Management (`/api/appointments*`)
- Maintains four independent statuses: `appointmentStatus` (`Pending | Confirmed | Completed | Cancelled`), `paymentStatus` (`Paid | Unpaid`), `consultationProgress` (`Pending | In-Progress | Completed`), and `attendance` (`Not Marked | Present | Absent`).
- `POST /api/appointments` — Patient-only; supports `Idempotency-Key` deduplication (`409 IDEMPOTENCY_CONFLICT` on slot mismatch), expires stale unpaid holds safely (compare-and-set by `appointmentId`), atomically reserves the slot for 10 minutes inside per-doctor concurrency lock + partial unique DB index (`409 SLOT_ALREADY_BOOKED` / `SLOT_ON_HOLD`), and derives patient/doctor/clinic/fee authoritatively on the server.
- `GET /api/appointments` — Patient-scoped paginated list with `group`, `search`, `status`, `paymentStatus`, `mode`, `dateFrom`, `dateTo`, `sort`, and top-level `counts`.
- `GET /api/appointments/:appointmentId` — Owner-verified restoration with lazy expiry reconciliation and fresh `serverTime`.
- `PATCH /api/appointments/:appointmentId/cancel` — Cancels eligible `Pending` + `Unpaid` reservation and releases the slot (`409` if already paid/confirmed/completed).
- `GET /api/appointments/:appointmentId/meeting` — Shared assigned patient/doctor online consultation room access returning `https://` URL within the join window.

### Operator Clinical Workspace (`/api/operator/appointments*`)
- `GET /api/operator/appointments` & `GET /api/operator/appointments/summary?date=YYYY-MM-DD` — Approved operator queue (privacy-minimized: omits `symptoms`/`medicalHistory`/`clinicalNotes`) and full-day `Asia/Dhaka` summary.
- `GET /api/operator/appointments/:appointmentId` — Owner-verified dossier with symptoms, history, `previousVisits`, `version`, and fine-grained `permissions`.
- `PATCH /api/operator/appointments/:appointmentId/attendance` & `/progress` — Optimistic `version` checking (`409 VERSION_CONFLICT`), strict `Pending -> In-Progress -> Completed` transitions (completing atomically sets `appointmentStatus = "Completed"`).
- `PUT /api/operator/appointments/:appointmentId/prescription/draft` & `POST /api/operator/appointments/:appointmentId/prescription` — Draft and single-issue digital prescriptions (`409 PRESCRIPTION_ALREADY_ISSUED`); patients cannot view drafts (`404`).
- `GET /api/appointments/:appointmentId/prescription` & `/prescription/download` — Shared patient/doctor view and authenticated PDFKit binary download (`application/pdf`, `nosniff`, `private, no-store`).
- `POST /api/operator/appointments/:appointmentId/notes`, `POST /notes/attachments`, `DELETE /notes/:noteId`, `GET /api/appointments/:appointmentId/notes`, `GET /notes/:noteId/download` — Private disk storage (`PRIVATE_UPLOAD_DIR`, never ImgBB) with strict `doctor_draft` vs `patient_visible` isolation.

### Admin Global Appointment Monitoring (`/api/admin/appointments*`)
- `GET /api/admin/appointments` & `GET /api/admin/appointments/:appointmentId` — Paginated monitoring with `summary` and lifecycle `timeline`, strictly stripping private clinical symptoms, medical history, notes, and meeting links.

---

## 10. SSLCommerz Sandbox Payments, Receipts & Admin Transaction Auditing (Implemented — Server Step 07, Commits 08–09)

### Gateway Checkout & Callbacks (`/api/payments*`)
- `POST /api/payments/initiate` — Patient-only, owner-verified; supports `Idempotency-Key`, validates active non-expired reservation (`410 RESERVATION_EXPIRED`, `409 ALREADY_PAID` / `APPOINTMENT_CANCELLED`), derives exact BDT amount from MongoDB, calls SSLCommerz v4 API (`sandbox.sslcommerz.com` / `securepay.sslcommerz.com`), and returns `{ paymentId, paymentReference, gatewayUrl, expiresAt }`.
- `POST /api/payments/success`, `/fail`, `/cancel`, `/ipn` (and `/api/payments/sslcommerz/{success,fail,cancel,ipn}` aliases) — Explicitly exempted from cookie-based CSRF & browser CORS rejection (never rely on browser cookies); authenticates strictly via server-to-server SSLCommerz Validation API (`val_id` + `store_id` + `store_passwd`), confirms exact `tran_id`, `amount`, and `BDT` currency, handles duplicate callbacks/IPNs idempotently, books slot & confirms appointment (`Confirmed` / `Paid`) when hold is active or marks `REQUIRES_RECONCILIATION` without double-booking when hold expired, and redirects browsers to `${CLIENT_URL}/{success|fail|cancel}?ref=${paymentReference}`.
- `GET /api/payments/status/:reference` — Patient-owner verified status restoration (`PENDING | PROCESSING | SUCCESS | FAILED | CANCELLED | EXPIRED | REQUIRES_RECONCILIATION`) with `canRetry` and `serverTime`.

### Payment History, Immutable Invoices & PDFKit Receipts
- `GET /api/payments/summary` — Patient totals (`totalPaidAmount`, `paidTransactionCount`, `pendingPaymentCount`, `currentMonthPaidAmount` in `Asia/Dhaka` month bounds) counting strictly verified `Paid` records.
- `GET /api/payments` & `GET /api/payments/:paymentId` — Paginated, filtered history (with `latestAppointmentPaid` / `canRetry`) and single-record lookup by `_id`, `paymentReference`, or `transactionId` omitting `valId`/`bankTranId`.
- `GET /api/payments/:paymentId/invoice` — Immutable verified consultation invoice snapshot (`409 UNPAID_TRANSACTION` if unpaid or pending reconciliation).
- `GET /api/payments/:paymentId/receipt` — Authorized (`patient` owner or `admin`) **PDFKit** binary receipt stream (`application/pdf`, `CareSync-Invoice-<InvoiceNumber>.pdf`, `nosniff`, `private, no-store`) including appointment details, verified doctor registration number, fee breakdown, and payment confirmation.

### Admin Financial Transaction Auditing (`/api/admin/transactions*`)
- `GET /api/admin/transactions` & `GET /api/admin/transactions/:transactionId` — Filtered paginated ledger with `summary.totalVerifiedRevenue` summing only verified `Paid` transactions, strictly excluding gateway secrets and raw validation IDs.

---

## 11. MongoDB Aggregation & Role-Based Analytics (Implemented — Server Step 08 — Challenge 01)

All analytics pipelines execute separate focused MongoDB aggregations (`$match`, `$group`, `$sort`, `$project`) with `Asia/Dhaka` timezone bucket extraction—never flat one-to-many joins that inflate revenue totals.

- `GET /api/analytics/operator` — Protected (`operator`, `requireApprovedOperator`), derives `doctorId` solely from verified session. Supports `dateFrom`, `dateTo`, `groupBy` (`day | week | month`). Runs 5 focused pipelines across `payments` (verified `Paid` + `SUCCESS` only), `appointments` (volume, status & consultation mode distribution), and `reviews` (average rating `null` when 0 reviews, star distribution, minimized recent feedback), plus unified `monthlyBreakdown` and equal-span `comparison`.
- `GET /api/analytics/patient` — Protected (`patient`), derives `patientId` solely from verified session. Aggregates verified `totalPaidAmount`, active `upcomingAppointments`, `completedAppointments`, `pendingPayments`, `savedSpecialists`, earliest active `nextAppointment` (`Confirmed` prioritized), `upcomingList`, and `recentAppointments`.
- `GET /api/admin/analytics` — Protected (`admin`). Supports `startDate`, `endDate`, `interval`, `timezone`. Aggregates verified platform `revenueTrend` & `revenueChangePercent`, `appointmentTrend`, `appointmentStatusDistribution`, `topSpecialties` + `topSpecialty`, `userGrowth`, and operational counts.

---

## 12. Gemini AI Health Assistant, Saved Specialists, Patient Reviews & Support Tickets (Implemented — Server Step 09, Commit 11)

### Google Gemini AI Health Assistant (`/api/ai/chat`)
- `POST /api/ai/chat` — Protected (`patient` only, rate-limited: 30 requests / 15 min). Accepts `{ message (1–2000 chars), conversationId?, history? (max 10 turns), language?: 'en' | 'bn' }`.
- **Deterministic Emergency Red-Flag Override:** Checks acute symptoms (chest pain, breathing distress, stroke signs, suicidal crisis, uncontrolled bleeding, seizure, poisoning) **before** calling Gemini. Immediately returns `urgency: "emergency"`, `isEmergency: true`, Bangladesh emergency numbers (`999`, `16263`), `recommendedDepartment: null`, and `recommendedDoctors: []`.
- **Server-Only OpenRouter (Primary) / Gemini (Fallback) & Strict DB Grounding:** Uses server-only `OPENROUTER_API_KEY` + `OPENROUTER_MODEL` (primary, e.g., `nvidia/nemotron-3.5-super-vl:free`, also accepting lowercase `openrouter_api_key`/`openrouter_model`) or `GEMINI_API_KEY` + `GEMINI_MODEL` fallback (`503 SERVICE_UNAVAILABLE` if neither is set for non-emergency queries). Maps `suggestedDepartmentSlug` strictly against active MongoDB `departments` and queries verified active specialists in that department (`recommendedDoctors`, up to 3); hallucinated slugs resolve cleanly to `null` / `[]`. Always returns mandatory non-diagnostic `disclaimer`.

### Saved Specialists / Patient Wishlist (`/api/saved-specialists*`)
- `GET /api/saved-specialists` — Protected (`patient`). Returns saved doctors ordered by `savedAt` descending, gracefully omitting suspended or ineligible specialists.
- `PUT /api/saved-specialists/:doctorId` — Protected (`patient`). Verifies target doctor exists & is eligible (`404` otherwise), idempotently saves (`unique { patientId, doctorId }` index), returns `{ doctorId, saved: true }`.
- `DELETE /api/saved-specialists/:doctorId` — Protected (`patient`). Idempotently removes saved doctor, returns `{ doctorId, saved: false }`.

### Patient Reviews & Public Doctor Reviews
- `POST /api/appointments/:appointmentId/review` — Protected (`patient` owner only). Enforces `appointmentStatus === "Completed"` (`409` otherwise) and single review per appointment (`409 DUPLICATE_RESOURCE`). Stores anonymized `patientName`, marks `appointment.hasReview = true`, and recomputes `DoctorProfile.averageRating` & `totalReviews`.
- `GET /api/doctors/:doctorId/reviews` — Public. Supports `page`, `limit` (`1..20`), and `sort` (`recent | highest | lowest`). Returns paginated reviews plus full-set `summary: { averageRating, totalReviews, distribution: [{ stars: 5..1, count, percentage }] }`.

### Public Contact Form & Admin Support Tickets
- `POST /api/contact` — Public (optional auth, rate-limited: 10 requests / 15 min, supports `Idempotency-Key` header). Returns minimal `201` `{ ticketId, status: "Open", createdAt }` without exposing internal `_id` or email.
- `GET /api/admin/tickets`, `GET /api/admin/tickets/:ticketId`, `PATCH /api/admin/tickets/:ticketId/status` — Protected (`admin`). Supports search, status (`open | in-progress | resolved`), date bounds, sorting, pagination, summary counts (`total`, `open`, `inProgress`, `resolved`), full ticket message + audit history, and canonical status normalization (`"Open" | "In Progress" | "Resolved"`).

---

## 13. Final Integration, Verification & Render Deployment (Completed — Server Step 10, Commit 12)

- All 10 server development steps (12 meaningful commits) are implemented and verified against the Next.js client API contract.
- See **[docs/DEPLOYMENT.md](./DEPLOYMENT.md)** and **[render.yaml](../render.yaml)** for Render Web Service deployment, MongoDB Atlas configuration, Vercel `API_ORIGIN` proxy pairing, and post-deployment smoke tests.
- See **[docs/ASSIGNMENT_COMPLIANCE.md](./ASSIGNMENT_COMPLIANCE.md)** for the full Assignment 10 requirement and 4 Technical Challenges audit matrix.
