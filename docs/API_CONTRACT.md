# CareSync Backend API Contract (Server Step 03 — Profiles, ImgBB & Doctor Verification)

> **Alignment:** Synchronized directly with the existing Next.js client (`C:\PH\A10\client\docs\` & `src/features/{auth,profile,operator,admin}/`).
> Endpoints marked **Implemented** are active now; remaining domain modules are **Planned** for Server Steps 04–10.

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

## 07. Health & Authorization Middleware (Steps 01–03)

- `GET /`, `GET /api/health`, `GET /api/health/ready`
- `authenticate`, `authorize(...roles)`, `requireApprovedOperator` (now validates `DoctorProfile.applicationStatus === 'approved'` against MongoDB).

---

## 08. Planned Server Modules (Steps 04–10)

- **Step 04:** `/api/home`, `/api/departments`, `/api/clinics*`, `/api/doctors*`, `/api/admin/departments*`
- **Step 05:** `/api/slots*`, `/api/doctors/:id/availability*`
- **Step 06:** `/api/appointments*`, `/api/operator/appointments*`, `/api/admin/appointments*`
- **Step 07:** `/api/payments*`, `/api/admin/transactions*`
- **Step 08:** `/api/analytics/operator` (`$match`, `$group`, `$project`), `/api/analytics/patient`, `/api/admin/analytics`
- **Step 09:** `/api/ai/chat`, `/api/saved-specialists*`, `/api/appointments/:id/review`, `/api/contact`, `/api/admin/tickets*`
- **Step 10:** End-to-end verification, demo seeding & Render deployment
