// Dates and times as the hub stores them, checked: not only the right shape
// but a real day (no 31 February) and a real time (no 99:99).

/** "YYYY-MM-DD", this century. */
export function isDate(v: string): boolean {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(v)) return false;
  const day = new Date(`${v}T12:00:00Z`);
  // a day the month doesn't have rolls into the next one
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === v;
}

/** "HH:MM", 24-hour. */
export const isTime = (v: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** "YYYY-MM-DDTHH:MM". */
export const isDateTime = (v: string): boolean => v[10] === "T" && isDate(v.slice(0, 10)) && isTime(v.slice(11));
