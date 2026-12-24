# CareSync Backend API Contract (Server Step 01 Foundation)

> **Alignment:** Synchronized directly with the existing Next.js client (`C:\PH\A10\client\docs\API_CONTRACT.md` & `src/lib/api.ts`).
> Endpoints marked **Implemented (Step 01)** are active now; all domain endpoints below are **Planned** and intentionally unmounted (`404 Route not found`) until their scheduled Server Step.

---

## 01. Architecture & Proxy Expectations

- **API Base Path:** `/api` (no `/v1` prefix — adding `/v1` or duplicating `/api/api/...` would break the Next.js client)
- **Local Development URL:** `http://localhost:5000`
- **Next.js Client Compatibility:** Client issues cookie-authenticated requests (`withCredentials: true`) to same-origin `/api/*`, rewritten by `client/next.config.ts` to `${API_ORIGIN}/api/*`.
- **CORS Allowlist:** Exact normalized origin match against `CLIENT_URL` and `ALLOWED_ORIGINS` (`http://localhost:3000`, planned production `https://caresync-health.vercel.app`) with `credentials: true`. Wildcards (`*`) are rejected.
- **Timezone & Currency Conventions:** Schedules use `Asia/Dhaka` (`YYYY-MM-DD` dates + `HH:mm` local time ranges) and ISO-8601 UTC timestamps (`createdAt`, `updatedAt`, `paidAt`). All financial amounts represent major **BDT** integers calculated authoritatively on the server.

## 02. Response, Error & Pagination Envelopes

### Success Response
```json
{
  "success": true,
  "message": "Data retrieved successfully",
  "data": {}
}
```

### Paginated Response (`src/utils/pagination.ts`)
```json
{
  "success": true,
  "message": "Doctors retrieved successfully",
  "data": [],
  "meta": {
    "page": 1,
    "limit": 10,
    "total": 100,
    "totalPages": 10,
    "hasNextPage": true,
    "hasPrevPage": false
  }
}
```

### Error Response (`src/middlewares/errorHandler.ts`)
```json
{
  "success": false,
  "message": "Validation failed. Please review the submitted fields.",
  "code": "VALIDATION_ERROR",
  "errors": [{ "field": "email", "message": "Please provide a valid email address." }]
}
```

## 03. Shared Domain Values (Synced with Client)

- **Roles (`UserRole`):** `"patient"` | `"operator"` | `"admin"`
- **Account Statuses:** `"active"` | `"suspended"` | `"pending"`
- **Doctor Application Statuses:** `"pending"` | `"approved"` | `"rejected"`
- **Verification Badges / States:** `"Pending"` | `"Approved"` | `"Rejected"` | `"Verified"` | `"Suspended"` (plus public `isVerified: boolean`)
- **Appointment Booking Statuses:** `"Pending"` | `"Confirmed"` | `"Completed"` | `"Cancelled"`
- **Consultation Progress:** `"Pending"` -> `"In-Progress"` -> `"Completed"`
- **Payment Statuses:** `"Paid"` | `"Unpaid"`
- **Consultation Modes:** `"Online"` | `"In-Person"`
- **Support Ticket Statuses:** `"Open"` | `"In Progress"` | `"Resolved"`

---

## 04. Currently Implemented Endpoints (Step 01)

| Endpoint | Method | Purpose | Status |
| --- | --- | --- | --- |
| `/` | `GET` | Public API identity & version check | **Implemented (Step 01)** |
| `/api/health` | `GET` | Lightweight process liveness probe (`{ status: "ok", timestamp }`) | **Implemented (Step 01)** |
| `/api/health/ready` | `GET` | Database readiness probe (`200` when MongoDB connected, `503` when disconnected) | **Implemented (Step 01)** |

---

## 05. Planned Server Modules & Implementation Schedule

| Planned Module / Route Group | Step | Key Client Contract Paths |
| --- | --- | --- |
| **Authentication & JWT Middleware** | Server Step 02 | `/api/auth/{register,login,google,me,logout}` (`401`/`403` JWT + HttpOnly cookies) |
| **Users, Profiles & Doctor Applications** | Server Step 03 | `/api/profile`, `/api/profile/avatar` (ImgBB), `/api/operator/profile`, `/api/operator/documents`, `/api/admin/users*`, `/api/admin/doctors*` |
| **Doctors, Departments & Clinics (+ Challenge 04)** | Server Step 04 | `/api/home`, `/api/departments`, `/api/clinics*`, `/api/doctors*`, `/api/admin/departments*` |
| **Consultation Slots** | Server Step 05 | `/api/slots*`, `/api/doctors/:id/availability*` |
| **Appointments, Collisions & Consultations (+ Challenge 02)** | Server Step 06 | `/api/appointments*`, `/api/operator/appointments*`, `/api/admin/appointments*` |
| **SSLCommerz Payments, Transactions & PDF Receipts** | Server Step 07 | `/api/payments*`, `/api/admin/transactions*` |
| **Operator & Platform Analytics (+ Challenge 01)** | Server Step 08 | `/api/analytics/operator` (`$match`, `$group`, `$project`), `/api/analytics/patient`, `/api/admin/analytics` |
| **AI Health Assistant, Saved Specialists, Reviews & Support** | Server Step 09 | `/api/ai/chat`, `/api/saved-specialists*`, `/api/appointments/:id/review`, `/api/contact`, `/api/admin/tickets*` |
| **Final Integration, Seeding, Security Audit & Render Deployment** | Server Step 10 | Live integration, assignment demo accounts & deployment verification |
