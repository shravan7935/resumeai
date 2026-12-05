<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/dbd19b12-bdbe-4b4f-8465-eb8d0724fdf0

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Firebase & Cloud Firestore

- **Project ID:** `ai-resume-analyzer-e1d58` (configured in `firebase.json` and `.firebaserc`)
- **Database Config & Indexes:** See [`docs/FIREBASE_DATABASE.md`](docs/FIREBASE_DATABASE.md) for Firebase Emulator ports (`9099`, `8080`, `9199`, `4000`), security rule testing, composite index definitions (`firestore.indexes.json`), and deployment instructions.
- **Useful Scripts:**
  - `npm run firebase:emulators` — Start local Auth, Firestore, Storage, and UI emulators
  - `npm run firebase:deploy:rules` — Deploy `firestore.rules` and `storage.rules`
  - `npm run firebase:deploy:indexes` — Deploy `firestore.indexes.json`

## Private Resume File Storage & Deployment Requirements

Under the Firebase Spark plan (without Firebase Storage), uploaded PDF/DOCX resume binaries are stored privately by the Express backend (`LocalDiskResumeFileStorageProvider` in `server/services/resumeStorageService.ts`) while Firestore `resumes/{id}` stores **only metadata, SHA-256 content hashes, and UID-scoped storage keys** (zero public `downloadUrl`s).

- **Storage Location Isolation:**
  - Configure `RESUME_STORAGE_DIR` in your server environment (`.env`) to a private directory **outside** `public/`, `dist/`, and any OneDrive-synced folder.
  - Default path when `RESUME_STORAGE_DIR` is unset: `%LOCALAPPDATA%\resumeai\resumes` on Windows, or `~/.resumeai-storage/resumes` on Linux/Docker.
  - `RESUME_STORAGE_DIR` safety validation actively rejects paths inside `public/`, `dist/`, or `OneDrive`.
- **Authenticated Endpoints:**
  - `POST /api/resumes` — Authenticated upload with magic-byte validation (`5 MB` max), per-user quotas (`MAX_RESUMES_PER_USER=25`, `MAX_RESUME_STORAGE_BYTES_PER_USER=52428800`), SHA-256 deduplication, and atomic rollback on metadata write failure.
  - `GET /api/resumes/:resumeId/download` — Authenticated binary download (`Authorization: Bearer <idToken>`, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`).
  - `GET /api/resumes/:resumeId/text` — Authenticated server-side text extraction for Job Match, Cover Letter, Skill Gap, and Re-scan.
  - `PUT /api/resumes/:resumeId` / `DELETE /api/resumes/:resumeId` / `DELETE /api/account` — UID-verified replacement, reference-counted deletion, and full account purge.
- **Deployment Persistence Note:**
  - Self-hosted Node/VM/Docker/Render/Railway deployments **must mount a persistent disk/volume** at `RESUME_STORAGE_DIR` (and `STATE_STORAGE_DIR` if using local fallback). Stateless/ephemeral containers without persistent volumes will lose locally stored files on container recycle unless `ResumeFileStorageProvider` is backed by a persistent network volume or external private S3/R2 adapter.
- **Operations & Security Runbooks:**
  - Backup & Recovery Strategy: [`docs/BACKUP_AND_RECOVERY.md`](docs/BACKUP_AND_RECOVERY.md)
  - Production Deployment Readiness: [`docs/DEPLOYMENT_READINESS.md`](docs/DEPLOYMENT_READINESS.md)
