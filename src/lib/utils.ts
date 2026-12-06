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
