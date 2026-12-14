import { assertEquals, assertThrows } from "jsr:@std/assert";
import { normalizeApplicationDeadline } from "./applicationDeadline.ts";

const END_OF_14_DEC_PKT = "2026-12-14T18:59:00.000Z";

Deno.test("date-only deadline defaults to 23:59 Asia/Karachi that date", () => {
  assertEquals(normalizeApplicationDeadline("2026-12-14"), END_OF_14_DEC_PKT);
});

Deno.test("legacy midnight UTC deadline defaults to 23:59 Asia/Karachi that UTC date", () => {
  assertEquals(normalizeApplicationDeadline("2026-12-14T00:00:00.000Z"), END_OF_14_DEC_PKT);
  assertEquals(normalizeApplicationDeadline("2026-12-14T00:00:00Z"), END_OF_14_DEC_PKT);
  assertEquals(normalizeApplicationDeadline("2026-12-14T00:00:00+00:00"), END_OF_14_DEC_PKT);
});

Deno.test("midnight UTC expressed as 5:00 AM PKT uses the same end-of-day default", () => {
  assertEquals(normalizeApplicationDeadline("2026-12-14T05:00:00+05:00"), END_OF_14_DEC_PKT);
});

Deno.test("an explicit closing time is stored as that instant", () => {
  assertEquals(
    normalizeApplicationDeadline("2026-12-14T15:00:00+05:00"),
    "2026-12-14T10:00:00.000Z",
  );
  assertEquals(normalizeApplicationDeadline(END_OF_14_DEC_PKT), END_OF_14_DEC_PKT);
});

Deno.test("normalizing 23:59 PKT is idempotent", () => {
  const once = normalizeApplicationDeadline("2026-12-14");
  assertEquals(normalizeApplicationDeadline(once), once);
});

Deno.test("blank deadline clears the column and invalid input is rejected", () => {
  assertEquals(normalizeApplicationDeadline(null), null);
  assertEquals(normalizeApplicationDeadline(undefined), null);
  assertEquals(normalizeApplicationDeadline("  "), null);
  assertThrows(() => normalizeApplicationDeadline("14 Dec 2026"), Error, "invalid_deadline");
  assertThrows(() => normalizeApplicationDeadline("2026-02-31"), Error, "invalid_deadline");
  assertThrows(() => normalizeApplicationDeadline("2026-12-14T23:59:00"), Error, "invalid_deadline");
});
