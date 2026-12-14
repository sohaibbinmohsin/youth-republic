import { assertEquals, assertThrows } from "jsr:@std/assert";
import {
  normalizeActivityEndAt,
  normalizeActivityStartAt,
  normalizeApplicationOpenAt,
  pktCalendarDate,
} from "./driveSchedule.ts";

const OPEN_14_DEC = "2026-12-13T19:00:00.000Z";
const END_14_DEC = "2026-12-14T18:59:59.000Z";

Deno.test("a date-only applications-open value is 12:00 AM PKT that date", () => {
  assertEquals(normalizeApplicationOpenAt("2026-12-14"), OPEN_14_DEC);
  assertEquals(normalizeApplicationOpenAt("2026-12-14T00:00:00.000Z"), OPEN_14_DEC);
  assertEquals(normalizeApplicationOpenAt("2026-12-14T00:00:00Z"), OPEN_14_DEC);
  assertEquals(normalizeApplicationOpenAt("2026-12-14T05:00:00+05:00"), OPEN_14_DEC);
});

Deno.test("a date-only drive start matches applications open", () => {
  assertEquals(normalizeActivityStartAt("2026-12-18"), "2026-12-17T19:00:00.000Z");
});

Deno.test("a date-only drive end is 11:59:59 PM PKT that date", () => {
  assertEquals(normalizeActivityEndAt("2026-12-14"), END_14_DEC);
  assertEquals(normalizeActivityEndAt("2026-12-20T00:00:00.000Z"), "2026-12-20T18:59:59.000Z");
});

Deno.test("an explicit time is kept and the default is idempotent", () => {
  assertEquals(
    normalizeApplicationOpenAt("2026-12-14T15:00:00+05:00"),
    "2026-12-14T10:00:00.000Z",
  );
  assertEquals(normalizeActivityEndAt("2026-12-14T18:00:00+05:00"), "2026-12-14T13:00:00.000Z");
  assertEquals(normalizeApplicationOpenAt(OPEN_14_DEC), OPEN_14_DEC);
  assertEquals(normalizeActivityEndAt(END_14_DEC), END_14_DEC);
  const once = normalizeActivityStartAt("2026-12-18");
  assertEquals(normalizeActivityStartAt(once), once);
});

Deno.test("blank schedule values are cleared and invalid values are rejected", () => {
  assertEquals(normalizeApplicationOpenAt(null), null);
  assertEquals(normalizeActivityStartAt(undefined), null);
  assertEquals(normalizeActivityEndAt("  "), null);
  assertThrows(() => normalizeApplicationOpenAt("14 Dec 2026"), Error, "invalid_datetime");
  assertThrows(() => normalizeActivityEndAt("2026-02-31"), Error, "invalid_datetime");
  assertThrows(() => normalizeActivityStartAt("2026-12-14T00:00:00"), Error, "invalid_datetime");
});

Deno.test("the PKT calendar date of midnight PKT is that drive day", () => {
  assertEquals(pktCalendarDate("2026-12-13T19:00:00.000Z"), "2026-12-14");
  assertEquals(pktCalendarDate("2026-12-14T18:59:59.000Z"), "2026-12-14");
  assertEquals(pktCalendarDate("not-a-date"), "");
});
