import type { SimDate } from './types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(d: SimDate): string {
  return `${String(d.day).padStart(2, '0')} ${MONTHS[d.month - 1]} ${d.year}`;
}

export function dateNum(d: SimDate): number {
  return d.year * 10000 + d.month * 100 + d.day;
}

/** Matchday 18 = Sat 19 Dec 1998; every matchday is 7 days later. Matchday 38 = Sat 8 May 1999. */
export function dateForMatchday(md: number): SimDate {
  const dt = new Date(Date.UTC(1998, 11, 19) + (md - 18) * 7 * 86400000);
  return { day: dt.getUTCDate(), month: dt.getUTCMonth() + 1, year: dt.getUTCFullYear() };
}

export const WINDOW_OPEN_NUM = 19990101;
export const WINDOW_CLOSE_NUM = 19990131;
export const DEADLINE_DATE: SimDate = { day: 31, month: 1, year: 1999 };
