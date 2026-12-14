// Applications open, drive start, and drive end are instants. A date with
// no time — including the legacy admin date input, which sends midnight UTC
// via `new Date("YYYY-MM-DD").toISOString()` — means:
//   * open and start: 00:00 Asia/Karachi (UTC+5, no daylight saving), stored
//     as 19:00:00Z on the previous UTC date;
//   * end: 23:59:59 Asia/Karachi, stored as 18:59:59Z on that same UTC date.
//
// 00:00:00.000Z is the sentinel for "no time was given". An explicit 5:00 AM
// PKT is that same instant and is stored as the default instead. Any other
// time is kept as the instant the caller sent.
//
// Keep this in lockstep with timestamptz_with_default_pkt_start() and
// timestamptz_with_default_pkt_end() in
// 0040_drive_schedule_pkt_defaults.sql. application_deadline uses
// 23:59:00 PKT and is normalized separately.

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const HAS_ZONE = /(?:Z|[+-]\d{2}:\d{2})$/i;
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

export type PktDayBoundary = "start" | "end";

export function normalizeApplicationOpenAt(value: string | null | undefined): string | null {
  return normalizePktDayBoundary(value, "start");
}

export function normalizeActivityStartAt(value: string | null | undefined): string | null {
  return normalizePktDayBoundary(value, "start");
}

export function normalizeActivityEndAt(value: string | null | undefined): string | null {
  return normalizePktDayBoundary(value, "end");
}

export function normalizePktDayBoundary(
  value: string | null | undefined,
  boundary: PktDayBoundary,
): string | null {
  if (value == null) return null;
  if (typeof value !== "string") throw new Error("invalid_datetime");
  const trimmed = value.trim();
  if (!trimmed) return null;

  // A zone-less datetime is interpreted in the runtime's local zone. Reject
  // it so the stored instant does not depend on where the function runs.
  if (!DATE_ONLY.test(trimmed) && !HAS_ZONE.test(trimmed)) {
    throw new Error("invalid_datetime");
  }

  const dateOnly = DATE_ONLY.exec(trimmed);
  if (dateOnly) {
    return boundaryIso(boundary, Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]));
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) throw new Error("invalid_datetime");

  if (isUtcMidnight(parsed)) {
    return boundaryIso(boundary, parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, parsed.getUTCDate());
  }

  return parsed.toISOString();
}

// "YYYY-MM-DD" in Asia/Karachi. Drive start dates are compared on this
// calendar date, not the UTC date of the stored instant: 00:00 PKT is
// 19:00Z the previous UTC date, and that previous date is not the drive day.
export function pktCalendarDate(instant: string | number | Date): string {
  const date = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const year = value("year");
  const month = value("month");
  const day = value("day");
  if (!year || !month || !day) return "";
  return `${year}-${month}-${day}`;
}

function isUtcMidnight(date: Date): boolean {
  return date.getUTCHours() === 0
    && date.getUTCMinutes() === 0
    && date.getUTCSeconds() === 0
    && date.getUTCMilliseconds() === 0;
}

function boundaryIso(boundary: PktDayBoundary, year: number, month: number, day: number): string {
  if (boundary === "start") return pktStartIso(year, month, day);
  return pktEndIso(year, month, day);
}

function pktStartIso(year: number, month: number, day: number): string {
  // 00:00:00 Asia/Karachi is 19:00:00Z on the previous UTC date.
  const utc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0) - PKT_OFFSET_MS);
  const pkt = new Date(utc.getTime() + PKT_OFFSET_MS);
  if (
    pkt.getUTCFullYear() !== year
    || pkt.getUTCMonth() !== month - 1
    || pkt.getUTCDate() !== day
    || pkt.getUTCHours() !== 0
    || pkt.getUTCMinutes() !== 0
    || pkt.getUTCSeconds() !== 0
  ) {
    throw new Error("invalid_datetime");
  }
  return utc.toISOString();
}

function pktEndIso(year: number, month: number, day: number): string {
  // 23:59:59 Asia/Karachi is 18:59:59Z, still the same calendar date in both
  // UTC and PKT. Date.UTC overflows invalid days (31 Feb becomes 3 Mar).
  const utc = new Date(Date.UTC(year, month - 1, day, 18, 59, 59, 0));
  if (
    utc.getUTCFullYear() !== year
    || utc.getUTCMonth() !== month - 1
    || utc.getUTCDate() !== day
  ) {
    throw new Error("invalid_datetime");
  }
  return utc.toISOString();
}
