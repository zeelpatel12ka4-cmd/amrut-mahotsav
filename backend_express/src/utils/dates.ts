/**
 * Resolve current calendar date in Asia/Kolkata (TRD §7.2).
 */
export function todayInKolkata(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function resolveEventDate(day1: string, day2: string, overrideDate?: string): string {
  if (overrideDate && (overrideDate === day1 || overrideDate === day2)) {
    return overrideDate;
  }
  const today = todayInKolkata();
  if (today === day2) return day2;
  return day1;
}
