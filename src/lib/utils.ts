/**
 * Helper utility for concatenating conditional classnames cleanly
 */
export function cn(...classes: (string | boolean | undefined | null)[]): string {
  return classes.filter(Boolean).join(' ');
}

/**
 * Format a number as percentage
 */
export function formatPercentage(value: number): string {
  return `${Math.round(value)}%`;
}

/**
 * Format date string, Date, or Firestore Timestamp into human readable format
 */
export function formatDate(dateVal?: unknown): string {
  if (!dateVal) return 'Recently';
  try {
    let date: Date | null = null;

    if (dateVal instanceof Date) {
      date = dateVal;
    } else if (
      typeof dateVal === 'object' &&
      dateVal !== null &&
      'toDate' in dateVal &&
      typeof (dateVal as { toDate: () => Date }).toDate === 'function'
    ) {
      date = (dateVal as { toDate: () => Date }).toDate();
    } else if (
      typeof dateVal === 'object' &&
      dateVal !== null &&
      ('seconds' in dateVal || '_seconds' in dateVal)
    ) {
      const secs =
        (dateVal as { seconds?: number; _seconds?: number }).seconds ??
        (dateVal as { _seconds?: number })._seconds;
      if (typeof secs === 'number' && Number.isFinite(secs)) {
        date = new Date(secs * 1000);
      }
    } else if (typeof dateVal === 'string') {
      const tsMatch = dateVal.match(/^Timestamp\(seconds=(\d+)/);
      if (tsMatch) {
        date = new Date(Number(tsMatch[1]) * 1000);
      } else {
        date = new Date(dateVal);
      }
    } else if (typeof dateVal === 'number') {
      date = new Date(dateVal);
    }

    if (!date || isNaN(date.getTime())) return 'Recently';

    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
  } catch {
    return 'Recently';
  }
}

/**
 * Validates and normalizes an external HTTP/HTTPS URL, blocking javascript:, data:, and file: XSS vectors.
 */
export function sanitizeExternalUrl(raw?: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Restricts router redirect targets to safe internal app paths, preventing open redirects (//evil.com, https://...).
 */
export function getSafeInternalRedirect(candidate?: unknown, fallback = '/dashboard'): string {
  if (typeof candidate !== 'string') return fallback;
  const trimmed = candidate.trim();
  if (
    !trimmed ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    trimmed.includes('://')
  ) {
    return fallback;
  }
  return trimmed;
}
