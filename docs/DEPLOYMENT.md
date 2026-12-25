# CareSync Backend — Production Deployment & Operations Guide

This guide covers deploying **CareSync API (`caresync-server`)** to **Render**, connecting it to **MongoDB Atlas**, configuring external providers (**Google OAuth**, **ImgBB**, **SSLCommerz Sandbox**, **Google Gemini**), and pairing it securely with the **Vercel Next.js Client** (`https://caresync-health.vercel.app`).

---

## 1. Prerequisites

- **GitHub Repository:** `https://github.com/iRfANhAiDeRABiR/b14-A-010-server` (branch `main`)
- **Node.js Runtime:** `>= 20.0.0` (matches `package.json` `engines.node`)
- **MongoDB Atlas Cluster:** Free M0 or dedicated cluster with a least-privilege database user (`readWrite` on database `caresync`)
- **Render Account:** Connected to the server GitHub repository
- **Vercel Client Project:** Configured with `API_ORIGIN` pointing to your deployed Render service URL

---

## 2. MongoDB Atlas Setup

1. Create a MongoDB Atlas cluster (e.g., `ap-southeast-1` / Singapore for low latency with Render Singapore).
2. Under **Database Access**, create an application database user with a strong generated password and grant `readWrite` on the `caresync` database.
3. Under **Network Access**, allow your Render outbound IPs (or `0.0.0.0/0` if using dynamic Render free-tier egress IPs, paired with strong database credentials and TLS).
4. Copy the SRV connection string into `MONGODB_URI`, including the database name:
   ```text
   mongodb+srv://<db-user>:<url-encoded-password>@<cluster-host>/caresync?retryWrites=true&w=majority
   ```

---

## 3. Render Web Service Deployment

You can deploy via the included **[render.yaml](../render.yaml)** Blueprint or manually in the Render Dashboard:

| Setting | Value |
| --- | --- |
| **Runtime** | Node |
| **Branch** | `main` |
| **Build Command** | `npm ci && npm run build` |
| **Start Command** | `npm start` |
| **Health Check Path** | `/api/health` |

### Required Production Environment Variables (Set in Render Dashboard)

| Variable | Recommended Production Value / Guidance |
| --- | --- |
| `NODE_ENV` | `production` |
| `TRUST_PROXY` | `true` (required behind Render's TLS reverse proxy for accurate rate-limiting IPs) |
| `MONGODB_URI` | Your MongoDB Atlas SRV URI |
| `JWT_SECRET` | Randomly generated 64-byte hex/base64 secret (`>= 32` characters) |
| `CLIENT_URL` | `https://caresync-health.vercel.app` |
| `ALLOWED_ORIGINS` | `https://caresync-health.vercel.app` (exact origins, comma-separated, never `*`) |
| `SERVER_URL` | `https://<your-render-service>.onrender.com` (used to build SSLCommerz callback URLs) |
| `AUTH_COOKIE_NAME` | `caresync_access` |
| `AUTH_COOKIE_SAMESITE` | `lax` when routed via Vercel `/api/:path*` rewrite proxy (use `none` only if calling Render cross-origin directly) |
| `GOOGLE_CLIENT_ID` | Google Cloud OAuth 2.0 Web Client ID (must match client's `NEXT_PUBLIC_GOOGLE_CLIENT_ID`) |
| `IMGBB_API_KEY` | Server-only ImgBB API key for public avatar uploads |
| `PRIVATE_UPLOAD_DIR` | `storage/private-credentials` (attach a Render Persistent Disk mounted at this path for durable private files across deploys) |
| `SSLCOMMERZ_STORE_ID` | SSLCommerz Sandbox Store ID |
| `SSLCOMMERZ_STORE_PASSWORD` | SSLCommerz Sandbox Store Password |
| `SSLCOMMERZ_IS_LIVE` | `false` (Sandbox mode) |
| `GEMINI_API_KEY` | Server-only Google AI Studio / Gemini API key |
| `GEMINI_MODEL` | `gemini-2.5-flash` |

> **Security Note:** Never commit `.env` files or expose `JWT_SECRET`, `MONGODB_URI`, `IMGBB_API_KEY`, `SSLCOMMERZ_STORE_PASSWORD`, or `GEMINI_API_KEY` in client code, logs, or Git history.

---

## 4. Vercel Next.js Client Pairing

The Next.js client (`client/next.config.ts`) proxies browser `/api/:path*` requests to `process.env.API_ORIGIN`.

In your **Vercel Project Settings -> Environment Variables**, set:

```text
API_ORIGIN=https://<your-render-service>.onrender.com
NEXT_PUBLIC_GOOGLE_CLIENT_ID=<same Google OAuth Web Client ID>
```

Because `/api/*` requests travel through the Vercel rewrite origin:
- `HttpOnly` JWT cookies (`caresync_access`) remain first-party (`SameSite=Lax; Secure; HttpOnly`).
- Origin/Referer CSRF protection validates `https://caresync-health.vercel.app` cleanly.
- SSLCommerz callbacks hit `https://<your-render-service>.onrender.com/api/payments/{success,fail,cancel,ipn}` (and `/api/payments/sslcommerz/*` aliases), verify server-to-server via SSLCommerz Validation API, and redirect the patient browser cleanly to `https://caresync-health.vercel.app/{success|fail|cancel}?ref=...`.

---

## 5. Initial Database Seeding

Run catalog and demonstration account seeding **once** against your target database using explicit opt-in environment variables (scripts are idempotent and refuse to run accidentally without opt-in):

```bash
# 1. Seed initial medical departments, clinics, and verified showcase specialists
DEMO_SEED_ENABLED=true npm run seed:catalog

# 2. Seed isolated demonstration accounts (local/staging where NODE_ENV != production)
# Set DEMO_SEED_ENABLED=true and DEMO_{ADMIN,PATIENT,OPERATOR}_{EMAIL,PASSWORD} in .env
npm run seed:demo-users
```

---

## 6. Post-Deployment Smoke Verification

After Render reports **Live**, run these verification checks:

```bash
# 1. Service banner
curl -i https://<your-render-service>.onrender.com/

# 2. Process liveness
curl -i https://<your-render-service>.onrender.com/api/health

# 3. MongoDB Atlas readiness (expects HTTP 200 with connected: true)
curl -i https://<your-render-service>.onrender.com/api/health/ready

# 4. Public homepage overview & catalog discovery
curl -i https://<your-render-service>.onrender.com/api/home
curl -i "https://<your-render-service>.onrender.com/api/doctors?page=1&limit=6"

# 5. Auth protection guard (expects HTTP 401 without cookie)
curl -i https://<your-render-service>.onrender.com/api/auth/me
```
