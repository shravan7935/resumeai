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
 * Format date string or Firestore Timestamp into human readable format
 */
export function formatDate(dateVal?: unknown): string {
  if (!dateVal) return 'Recently';
  try {
    if (
      typeof dateVal === 'object' &&
      dateVal !== null &&
      'toDate' in dateVal &&
      typeof (dateVal as { toDate: () => Date }).toDate === 'function'
    ) {
      return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format((dateVal as { toDate: () => Date }).toDate());
    }
    const date = new Date(dateVal as string | number | Date);
    if (isNaN(date.getTime())) return String(dateVal);
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
  } catch {
    return 'Recently';
  }
}
