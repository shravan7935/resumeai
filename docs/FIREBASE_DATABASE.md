# Firebase & Cloud Firestore Configuration Guide

This document describes the Firebase project setup, Firestore composite indexes, security rules, and local Firebase Emulator workflow for **AI Resume Analyzer**.

---

## 1. Firebase Project Configuration

- **Production Project ID:** `ai-resume-analyzer-e1d58`
- **Firestore Database ID:** `(default)`
- **Storage Bucket:** `ai-resume-analyzer-e1d58.firebasestorage.app`
- **Configuration Files:**
  - `firebase.json` — Defines paths for Firestore rules (`firestore.rules`), Firestore composite indexes (`firestore.indexes.json`), Storage rules (`storage.rules`), and Emulator Suite ports.
  - `.firebaserc` — Maps the `default` Firebase CLI project alias to `ai-resume-analyzer-e1d58`.
  - `firebase-applet-config.json` / `.env` — Supplies public Firebase Web SDK configuration (`VITE_FIREBASE_*`) without altering production defaults.

> **Security Note:** Never commit credentials, `.env`, or `FIREBASE_SERVICE_ACCOUNT_JSON` into `firebase.json`, `.firebaserc`, or version control.

---

## 2. Firebase CLI (`firebase-tools`) Setup

`firebase-tools` is **not** installed globally on this workspace by default and is intentionally omitted from `package.json` `dependencies` / `devDependencies` to keep application installs lightweight.

Choose either option before running Firebase CLI scripts:

- **Global install (recommended for local development):**
  ```bash
  npm install -g firebase-tools
  firebase login
  ```
- **Dev dependency in CI / pinned team setups (optional):**
  ```bash
  npm install -D firebase-tools
  ```
- **On-demand without installing:**
  ```bash
  npx firebase-tools emulators:start --project ai-resume-analyzer-e1d58
  ```

*(Java JRE 11+ is also required by Firebase CLI to run the Firestore and Storage emulators locally.)*

---

## 3. Emulator Suite Ports

Configured in `firebase.json` with `singleProjectMode: true` on `127.0.0.1` so they do not conflict with the Express/Vite app server (`3000`) or Vite preview server (`4173`):

| Service | Host | Port | Purpose |
| --- | --- | --- | --- |
| **Authentication** | `127.0.0.1` | `9099` | Local Auth signup/signin & ID token minting |
| **Cloud Firestore** | `127.0.0.1` | `8080` | Local Firestore DB + live `firestore.rules` evaluation |
| **Firebase Storage** | `127.0.0.1` | `9199` | Local resume upload bucket + `storage.rules` evaluation |
| **Emulator UI** | `127.0.0.1` | `4000` | Visual inspector at `http://127.0.0.1:4000` |

---

## 4. Starting Emulators & Testing Security Rules

### Start the Emulators
```bash
npm run firebase:emulators
```
Or directly:
```bash
firebase emulators:start --project ai-resume-analyzer-e1d58
```

### Run Tests Against the Emulators
- **Backend & Service Unit/Integration Tests (Vitest):**
  ```bash
  npm test
  ```
- **Local Security Rules & Repository Integration via Emulators:**
  Run commands inside an emulator session with `firebase emulators:exec`:
  ```bash
  firebase emulators:exec --project ai-resume-analyzer-e1d58 "npm test"
  ```
- **Pointing Node REST / Emulator Tools Manually:**
  When targeting the local Firestore/Auth emulators from CLI tools or integration harnesses, set standard emulator environment variables in your shell (never in committed production config):
  ```powershell
  $env:FIRESTORE_EMULATOR_HOST="127.0.0.1:8080"
  $env:FIREBASE_AUTH_EMULATOR_HOST="127.0.0.1:9099"
  $env:FIREBASE_STORAGE_EMULATOR_HOST="127.0.0.1:9199"
  ```
- **Testing `firestore.rules` and `storage.rules` Coverage:**
  1. Start emulators with `npm run firebase:emulators`.
  2. Open `http://127.0.0.1:4000` (Emulator UI) → **Firestore** / **Authentication** / **Storage** tabs.
  3. Verify unauthenticated reads/writes are rejected (`permission-denied`), authenticated owners can create/read/update/delete their own documents (`users`, `resumes`, `analyses`, `jobMatches`, `coverLetters`, `recommendationActions`, `skillRoadmaps`, `jobApplications`, `rateLimits`, `operationLocks`, `analysisCache`, `notificationJobs`, `notificationDeliveries`), cross-user access fails, and `storage.rules` rejects files over 5 MB or non-PDF/DOCX content types.

---

## 5. Composite Indexes (`firestore.indexes.json`)

Firestore builds single-field indexes automatically for queries like `where('userId', '==', uid)`. Composite indexes in `firestore.indexes.json` cover multi-field filters and `where(...) + orderBy(...)` queries:

| Collection | Index Fields | Sort Direction | Supporting Queries |
| --- | --- | --- | --- |
| `analyses` | `userId`, `resumeId` | `ASC`, `ASC` | `getAnalysesForResume` (`where userId ==` + `where resumeId ==`) |
| `coverLetters` | `userId`, `createdAt` | `ASC`, `DESC` | `getUserCoverLetters` (`where userId ==` + `orderBy createdAt desc`) |
| `jobApplications` | `userId`, `updatedAt` | `ASC`, `DESC` | `getJobApplications` (`where userId ==` + `orderBy updatedAt desc`) |
| `jobMatches` | `userId`, `createdAt` | `ASC`, `DESC` | `getUserJobMatches` (`where userId ==` + `orderBy createdAt desc`) |
| `recommendationActions` | `userId`, `analysisId` | `ASC`, `ASC` | `getRecommendationActions` / delete cleanup (`where userId ==` + `where analysisId ==`) |
| `skillRoadmaps` | `userId`, `createdAt` | `ASC`, `DESC` | `getUserSkillRoadmaps` (`where userId ==` + `orderBy createdAt desc`) |
| `notificationJobs` | `status`, `nextAttemptAtMs` | `ASC`, `ASC` | Worker due-job query (`status` + `nextAttemptAtMs <= now` ordered by `nextAttemptAtMs`) |
| `notificationJobs` | `userId`, `createdAtMs` | `ASC`, `DESC` | Per-user notification history (`userId ==` + `orderBy createdAtMs desc`) |

> **Query Compatibility Note:** Firestore requires inequality filters (such as `nextAttemptAtMs <= now`) to match the first `orderBy` field after equality filters, so worker queries on `notificationJobs` must order by `nextAttemptAtMs ASC` rather than `createdAtMs`.

---

## 6. Deploying Rules & Indexes to Production (`ai-resume-analyzer-e1d58`)

### Deploy Security Rules (`firestore.rules` + `storage.rules`)
```bash
npm run firebase:deploy:rules
```

### Deploy Composite Indexes (`firestore.indexes.json`)
```bash
npm run firebase:deploy:indexes
```

---

## 7. Verifying Deployed Indexes

After running `npm run firebase:deploy:indexes`:

1. **CLI Verification:**
   ```bash
   firebase firestore:indexes --project ai-resume-analyzer-e1d58
   ```
   Confirm every index from `firestore.indexes.json` appears with matching field paths and sort orders.
2. **Firebase Console Verification:**
   Open **Firebase Console → Project `ai-resume-analyzer-e1d58` → Firestore Database → Indexes → Composite**. Wait until all indexes show status **Enabled** (newly deployed indexes start in **Building** before switching to **Enabled**).
3. **Application Verification:**
   Once **Enabled**, signed-in queries for Cover Letters, Job Matches, Job Tracker, Skill Gap Roadmaps, and Resume-scoped Analyses should succeed directly on Cloud Firestore without triggering composite-index fallback warnings.
