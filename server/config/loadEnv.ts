import dotenv from 'dotenv';
import fs from 'fs';

const DEFAULT_EXTERNAL_SECRETS_FILE = 'C:\\secrets\\resumeai\\secrets.env';

let loaded = false;

/**
 * Loads non-sensitive workspace config (.env) first, then loads external server-only
 * secrets from outside OneDrive sync (e.g. C:\secrets\resumeai\secrets.env) without
 * overriding explicit process/OS environment variables.
 */
export function loadServerEnv(): void {
  if (loaded) return;
  loaded = true;

  dotenv.config({ quiet: true });

  if (process.env.NODE_ENV !== 'test') {
    const externalPath =
      (process.env.RESUMEAI_SECRETS_FILE || '').trim() || DEFAULT_EXTERNAL_SECRETS_FILE;
    try {
      if (externalPath && fs.existsSync(externalPath) && fs.statSync(externalPath).isFile()) {
        dotenv.config({ path: externalPath, override: false, quiet: true });
      }
    } catch {
      // Fall back to OS environment variables if external secret file is inaccessible
    }
  }
}
