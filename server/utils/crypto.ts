import crypto from 'crypto';

/**
 * Deterministic hash generator for request parameters, lock keys, and deduplication keys.
 */
export function hashString(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex').substring(0, 16);
}

/**
 * Generates a collision-resistant document ID safe for Firestore document paths.
 */
export function toSafeDocId(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex').substring(0, 32);
}

export function generateToken(): string {
  return crypto.randomUUID();
}
