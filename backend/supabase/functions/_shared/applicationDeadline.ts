// Application deadlines are an instant. A date with no time — including the
// legacy admin date input, which sends midnight UTC via
// `new Date("YYYY-MM-DD").toISOString()` — means the end of that calendar
// date in Pakistan: 23:59 Asia/Karachi (UTC+5, no daylight saving), stored
// as 18:59:00Z.
//
// 00:00:00.000Z is the sentinel for "no time was given". An explicit close
// of 5:00 AM PKT is that same instant and is stored as 23:59 PKT instead.
// Any other time is kept as the instant the caller sent.
//
// Keep this in lockstep with application_deadline_with_default_pkt_end()
// in 0039_application_deadline_end_of_pkt_day.sql.

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const HAS_ZONE = /(?:Z|[+-]\d{2}:\d{2})$/i;

export function normalizeApplicationDeadline(value: string | null | undefined): string | null {
  if (value == null) return null;
  if (typeof value !== "string") throw new Error("invalid_deadline");
  const trimmed = value.trim();
  if (!trimmed) return null;

  // A zone-less datetime is interpreted in the runtime's local zone. Reject
  // it so the stored instant does not depend on where the function runs.
  if (!DATE_ONLY.test(trimmed) && !HAS_ZONE.test(trimmed)) {
    throw new Error("invalid_deadline");
  }

  const dateOnly = DATE_ONLY.exec(trimmed);
  if (dateOnly) {
    return endOfPktDayIso(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]));
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) throw new Error("invalid_deadline");

  if (isUtcMidnight(parsed)) {
    return endOfPktDayIso(parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, parsed.getUTCDate());
  }

  return parsed.toISOString();
}

function isUtcMidnight(date: Date): boolean {
  return date.getUTCHours() === 0
    && date.getUTCMinutes() === 0
    && date.getUTCSeconds() === 0
    && date.getUTCMilliseconds() === 0;
}

function endOfPktDayIso(year: number, month: number, day: number): string {
  // 23:59:00 Asia/Karachi is 18:59:00Z, and that instant is still the same
  // calendar date in both UTC and PKT. Date.UTC overflows invalid days
  // (31 Feb becomes 3 Mar), so reject those before storing them.
  const utc = new Date(Date.UTC(year, month - 1, day, 18, 59, 0, 0));
  if (
    utc.getUTCFullYear() !== year
    || utc.getUTCMonth() !== month - 1
    || utc.getUTCDate() !== day
  ) {
    throw new Error("invalid_deadline");
  }
  return utc.toISOString();
}
