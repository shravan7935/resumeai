# Production Deployment Readiness Checklist (AI Resume Analyzer)

This document summarizes the verified architecture, required configuration, operational constraints, and outstanding operator prerequisites for running **AI Resume Analyzer** (`ai-resume-analyzer-e1d58`) cleanly in production.

---

## 1. Architecture & Runtime Baseline

- **Runtime**: Node.js `v20+` (verified in this workspace on Node.js `v26.13.0`), Express `4.x`, React + Vite SPA served by the same Node process (`dist/` + `/api/*`).
- **Build Command**: `npm run build` (produces `dist/index.html`, `dist/assets/*`, and `dist/server.cjs`).
- **Production Startup Command**: `NODE_ENV=production node dist/server.cjs` (or `npm start`).
- **Firebase Plan**: **Spark (FREE)**. Do **not** assume Firebase Storage, Cloud Functions, or Blaze-only scheduled Firestore exports exist.

---

## 2. Required & Recommended Environment Variables

### Server-Only Variables (Never prefix with `VITE_`)
| Variable | Required in Prod? | Purpose / Safe Setting |
|---|---|---|
| `NODE_ENV` | **Yes** | Must be `production`. |
| `PORT` | Recommended | Express listen port (default `3000`). |
| `GEMINI_API_KEY` | **Yes** (or external secrets file) | Loaded from `C:\secrets\resumeai\secrets.env` / `RESUMEAI_SECRETS_FILE` outside project. |
| `GEMINI_MODEL` / `GEMINI_FALLBACK_MODELS` | Recommended | Default `gemini-3.1-flash-lite` and fallback list. |
| `RESUME_STORAGE_DIR` | **Yes** | Persistent directory outside `public/`, `dist/`, and OneDrive. Validated for writability on startup (`startServer()`). |
| `STATE_STORAGE_DIR` | Recommended | Persistent directory for local fallback state (`.resumeai-state` default). |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Recommended | Path to external JSON (`C:\secrets\resumeai\firebase-service-account.json`) for Firestore background persistence/locks/rate-limits. |
| `PERSISTENT_STATE_MODE` | Optional | `auto` (default), `firestore`, or `local`. |
| `CSP_MODE` | Recommended | Keep `report-only` until live browser audit passes; then switch to `enforce`. |
| `TRUST_PROXY` | **Conditional** | `false` (default, direct Node). Set `1` (or `loopback` / `uniquelocal`) **only** behind a reverse proxy. Never `true` (rejected at startup). |
| `CORS_ALLOWED_ORIGINS` | **Conditional** | Leave empty (`""`) for single-origin deployment. Provide exact HTTPS comma-separated origins only if frontend is hosted separately (no `*`, no `localhost` in prod). |
| `HSTS_MAX_AGE_SECONDS` | Optional | Default `15552000` (180 days). Emitted strictly on production non-localhost HTTPS responses. |
| `HEALTH_DIAGNOSTICS_TOKEN` | Recommended | High-entropy operator token enabling `GET /api/health/diagnostics`. Leave unset to keep diagnostics disabled. |
| `RATE_LIMIT_*` | Optional | Sliding-window rate-limit tunables documented in [`.env.example`](../.env.example). |

### Frontend Build-Time Variables (`VITE_*`)
- `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_FIRESTORE_DATABASE_ID`.
- Optional App Check (when enabled in Console): `VITE_FIREBASE_APPCHECK_PROVIDER` (`enterprise` or `v3`), `VITE_FIREBASE_APPCHECK_SITE_KEY` (production key without localhost; never set `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN` in production).

---

## 3. Health Checks & Monitoring

- **Public Liveness Path**: `GET /api/health`
  - Returns minimal JSON (`status`, `service`, `version`, `time`, `requestId`) with zero expensive downstream probes and zero internal metrics or credentials.
- **Internal Diagnostics Path**: `GET /api/health/diagnostics`
  - Disabled (`403 DIAGNOSTICS_DISABLED`) unless `HEALTH_DIAGNOSTICS_TOKEN` is configured.
  - Requires `X-Diagnostics-Token: <token>` or `Authorization: Bearer <token>`.
  - Reports persistence mode/service-account readiness (`not_configured`/`invalid`/`authenticated`/`temporarily_unavailable`), `storage.writable`, email provider readiness, and aggregate counters without exposing secrets or file paths.

---

## 4. Reverse Proxy, HTTPS & Security Rollout Status

- **HTTPS Termination**: Required in production for HSTS (`Strict-Transport-Security`), App Check, Firebase Auth cookies/popups, and secure Bearer transport.
- **`TRUST_PROXY` Alignment**: If terminated at a reverse proxy/load balancer, configure `TRUST_PROXY=1` (exact hop count) so `resolveRequestHttps`, HSTS, CORS same-origin checks, and `resolveClientIp` read `X-Forwarded-Proto`/`X-Forwarded-Host`/`X-Forwarded-For` accurately without trusting spoofed client headers when direct.
- **CSP Status**: Currently set to `CSP_MODE=report-only` (`Content-Security-Policy-Report-Only`). Monitor live browser console / `SecurityPolicyViolationEvent` across Sign-In popup, PDF/DOCX uploads, AI analysis, and App Check before enabling `CSP_MODE=enforce`.
- **Rate-Limiting Limitation**: Rate limiting uses `RateLimitRepository` (`rateLimits` in Firestore via atomic REST transactions when remote Firestore is active, with durable local disk fallback `rate-limits.json`). Multi-replica distributed rate limiting requires active remote Firestore access (`FIREBASE_SERVICE_ACCOUNT_JSON`); when Firestore is unavailable or `PERSISTENT_STATE_MODE=local`, fallback enforces quotas on a **single Node instance only** (never failing open, but not shared across multiple horizontal replicas). Health and diagnostics IP limits intentionally use `localOnly: true` to avoid consuming Spark Firestore quotas.

---

## 5. Firebase Spark Limitations & Pre-Launch Prerequisites

Before deploying to a live host, an operator must still provision:
1. **External Secrets**: Keep `GEMINI_API_KEY`, `HEALTH_DIAGNOSTICS_TOKEN`, and `C:\secrets\resumeai\firebase-service-account.json` outside the repository.
2. **Persistent Disk Mounts**: Attach persistent storage volumes for `RESUME_STORAGE_DIR` (and `STATE_STORAGE_DIR`) and configure encrypted snapshots per [`BACKUP_AND_RECOVERY.md`](./BACKUP_AND_RECOVERY.md).
3. **Spark Plan Quotas**: Stay within Firebase Spark Firestore read/write/delete daily quotas and rule limits; note Firebase Storage and scheduled Blaze-only GCP Firestore exports are unavailable without upgrading billing.
4. **Live Browser Verification**: Verify zero CSP `report-only` violations in production/staging Chromium before switching `CSP_MODE=enforce`, and register production App Check reCAPTCHA keys (separate from localhost).
