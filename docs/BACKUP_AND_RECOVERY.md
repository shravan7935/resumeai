# Backup & Recovery Guide (AI Resume Analyzer)

This document describes the production backup and disaster-recovery design for the **AI Resume Analyzer** (`ai-resume-analyzer-e1d58`) under the **Firebase Spark** plan with private backend filesystem storage (`LocalDiskResumeFileStorageProvider`).

> [!IMPORTANT]
> User resume files must remain private and encrypted at rest on operator-controlled persistent volumes or offline backup media. Never upload raw user resumes to public buckets, OneDrive-synced directories, or third-party cloud storage services without explicit security review.

---

## 1. What Must Be Backed Up

| Component | Default / Configured Location | Contents | Authority |
|---|---|---|---|
| **Private Resume Binaries** | `RESUME_STORAGE_DIR` (Windows default: `%LOCALAPPDATA%\resumeai\resumes`; Linux default: `~/.resumeai-storage/resumes`) | Per-user PDF/DOCX binaries organized under `<RESUME_STORAGE_DIR>/<uid>/<objectId>.(pdf\|docx)` | Authoritative binary store |
| **Backend State Directory** | `STATE_STORAGE_DIR` (default: `.resumeai-state`) | Fallback state stores (`resumes-metadata.json`, `rate-limits.json`, `operation-locks.json`, `analysis-cache.json`, `analysis-jobs.json`, `notification-jobs.json`) | Fallback / local durable state |
| **Cloud Firestore (`ai-resume-analyzer-e1d58`)** | Firebase Project `ai-resume-analyzer-e1d58` | Collections: `resumes` (metadata, SHA-256 `contentHash`, `storageKey`), `analyses`, `jobMatches`, `coverLetters`, `skillRoadmaps`, `jobApplications`, `rateLimits`, `operationLocks`, `analysisCache`, `analysisJobs`, `notificationJobs` | Authoritative metadata & user records |
| **External Secrets (Backup Securely & Offline)** | `C:\secrets\resumeai\firebase-service-account.json`, `C:\secrets\resumeai\secrets.env` | Service account JSON, `GEMINI_API_KEY`, `HEALTH_DIAGNOSTICS_TOKEN`, optional email keys | Operator secrets |

---

## 2. Persistent Disk & Volume Requirements

- **Dedicated Persistent Volume**: In any VM, Windows Server, or container host, mount a dedicated persistent disk or volume at `RESUME_STORAGE_DIR` (and `STATE_STORAGE_DIR` when `PERSISTENT_STATE_MODE` can fall back to `local`).
- **Path Isolation**: Never point `RESUME_STORAGE_DIR` inside `public/`, `dist/`, or any OneDrive-synced folder (`validateStorageConfig` blocks these paths at startup).
- **Permissions**: Directories are created with `0o700` and files with `0o600` on POSIX hosts; on Windows hosts, restrict NTFS ACLs to the Node service account and system administrators only.
- **Disk Capacity Monitoring**: Monitor free disk space on `RESUME_STORAGE_DIR`. Per-user defaults (`MAX_RESUME_FILE_SIZE_BYTES=5242880`, `MAX_RESUMES_PER_USER=25`, `MAX_RESUME_STORAGE_BYTES_PER_USER=52428800`) cap single-user growth, while unhandled `ENOSPC`/`EDQUOT` returns `HTTP 507 STORAGE_CAPACITY_EXCEEDED`.

---

## 3. Consistent Snapshot Strategy (Binaries + Metadata)

Because resume binaries live on local disk (`RESUME_STORAGE_DIR`) while authoritative `resumes/{id}` metadata lives in Firestore, naive asynchronous copies can capture a file before metadata commits or delete metadata before copying binaries:

1. **Snapshot Window / Quiesce (Recommended)**:
   - Temporarily stop writes or drain in-flight uploads (maintenance window or filesystem snapshot lock), OR capture an atomic OS/volume snapshot (VSS on Windows, LVM/ZFS/block snapshot on Linux) so `RESUME_STORAGE_DIR` and `STATE_STORAGE_DIR` are point-in-time consistent.
2. **Stale Temp Exclusion**:
   - Exclude temporary staging files matching `.upload-*.tmp` inside user folders during backup copy (they are uncommitted partial writes; `cleanupStaleTempFiles()` also prunes temp files older than 1 hour).
3. **Metadata Export (Spark-Compatible)**:
   - Under Firebase Spark, scheduled managed Cloud Storage Firestore exports (`gcloud firestore export`) require Blaze billing. On Spark, export Firestore collections using a **read-only authenticated script** (using `firebase-service-account.json` against Firestore REST / Admin SDK) into an operator-controlled encrypted archive alongside the filesystem backup, and also back up `STATE_STORAGE_DIR` if running in `auto`/`local` mode.
   - **Step-by-Step Spark Backup Runbook (Non-Destructive)**:
     1. **Quiesce or Snapshot**: Enable maintenance window (or take an atomic filesystem volume snapshot via VSS/LVM/block snapshot).
     2. **Copy `RESUME_STORAGE_DIR`** excluding `.upload-*.tmp` staging files into a dated staging folder on an encrypted backup volume.
     3. **Copy `STATE_STORAGE_DIR`** (`rate-limits.json`, `resumes-metadata.json`, `analysis-jobs.json`, `notification-jobs.json`, etc.).
     4. **Export Firestore Collections (Read-Only)**: Using the external service account (`C:\secrets\resumeai\firebase-service-account.json`), export `users`, `resumes`, `analyses`, `jobMatches`, `coverLetters`, `recommendationActions`, `skillRoadmaps`, and `jobApplications` to JSON (never storing the export inside `OneDrive`, `public/`, or `dist/`).
     5. **Back Up External Secrets Separately**: Store an offline encrypted copy of `C:\secrets\resumeai\firebase-service-account.json` and `C:\secrets\resumeai\secrets.env` in a separate password/KMS-protected vault (never bundled with app data backups).
     6. **Encrypt & Verify**: Encrypt the backup archive (AES-256 / BitLocker / LUKS / `age`) and verify SHA-256 checksums before rotating old backups.
4. **Consistency Order**:
   - **During normal uploads/replacements (`resumeStorageController.ts`)**: Binaries are written atomically (`.tmp` + `rename`) *before* `metadataRepository.save()` commits; on metadata failure, rollback deletes the newly written blob.
   - **During deletions**: `metadataRepository.deleteRecord()` removes Firestore metadata *before* `storageProvider.deleteObject()` removes the blob (reference-checked against `storageKey` duplicates).

---

## 4. Backup Retention & Encryption Recommendations

- **Encryption at Rest**: Store backups on BitLocker-encrypted Windows volumes, LUKS-encrypted Linux volumes, or AES-256 encrypted archive containers (`7z` / `gpg` / age) using keys separate from the application server.
- **Access Control**: Restrict backup storage to dedicated operator/backup credentials; never store backups in the repository directory or public shares.
- **Retention Schedule (Recommended Baseline)**:
  - **Daily incremental / snapshot**: retain 7–14 days.
  - **Weekly full encrypted archive**: retain 4 weeks.
  - **Verify restores monthly** in an isolated local environment with a test UID/directory.
- **Account Deletion Compliance (`DELETE /api/account`)**: Note that user account deletions purge live files (`RESUME_STORAGE_DIR/<uid>`) and live metadata; retained backups age out naturally on the retention schedule (or can be purged selectively if required by policy).

---

## 5. Restore & Reconciliation Procedures

### A. Full Server Recovery After Failure
1. Provision persistent storage mount(s) and external secret files (`C:\secrets\resumeai\firebase-service-account.json`, `secrets.env`).
2. Restore `RESUME_STORAGE_DIR` (preserving `<uid>/<objectId>.(pdf|docx)` hierarchy and `0o700`/`0o600` ACLs) and `STATE_STORAGE_DIR`.
3. Remove any leftover `.upload-*.tmp` files in `RESUME_STORAGE_DIR` (`cleanupStaleTempFiles` also handles files older than 1 hour automatically).
4. Start the server (`npm run build && npm start`) and verify:
   - Startup checks pass without `FATAL: Private resume storage directory is not writable`.
   - `GET /api/health` returns `200 OK`.
   - Authenticated `GET /api/health/diagnostics` (with `X-Diagnostics-Token`) shows `readiness.storage.writable === true`.

### B. Reconciling Metadata vs. Filesystem Consistency
- **Case 1 — Orphan binary on disk (upload crashed right before rollback or interrupted deletion)**:
  - `resumes/{id}` does not reference `users/<uid>/resumes/<objectId>.(pdf|docx)`.
  - Impact: consumes disk quota counted by `getUserUsage(uid)` without user-visible record; **safe to quarantine** to a review folder after checking no active Firestore `resumes` doc (`deletedAt == null`) references its `storageKey`.
- **Case 2 — Metadata record points to missing binary (`ENOENT` on disk)**:
  - `GET /api/resumes/:resumeId/download` and `/text` fail closed with `404 OBJECT_NOT_FOUND` (`"This resume file could not be found in storage. Please upload it again."`) without corrupting data.
  - Restore the missing file from the latest backup using its exact `storageKey` path (`<RESUME_STORAGE_DIR>/<uid>/<objectId>.<ext>`) and verify its SHA-256 hash matches `contentHash` in `resumes/{id}`.
- **Case 3 — Interrupted `DELETE /api/account`**:
  - `deleteAccountCache` executes all purge steps via `Promise.allSettled` and returns `503 PARTIAL_PURGE_ERROR` if a remote repository fails transiently while ensuring local binaries and local metadata still clean up. Re-running `DELETE /api/account` (or operator cleanup by UID) is idempotent.
