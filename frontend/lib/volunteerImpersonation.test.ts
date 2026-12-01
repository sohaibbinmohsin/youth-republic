import { afterEach, describe, expect, it } from "vitest";
import {
  VOLUNTEER_VIEW_COOKIE,
  VOLUNTEER_VIEW_STORAGE_KEY,
  clearVolunteerView,
  isVolunteerViewToken,
  persistVolunteerView,
  readActiveVolunteerView,
  volunteerViewTokenFromRequest,
} from "./volunteerImpersonation";

function token(payload: Record<string, unknown>) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.sig`;
}

const live = () => token({
  volunteer_id: "vol-1",
  volunteer_name: "Amina Khan",
  actor_type: "impersonation",
  writes_blocked: true,
  impersonating: true,
  exp: Math.floor(Date.now() / 1000) + 1800,
});

afterEach(() => {
  clearVolunteerView();
  window.sessionStorage.clear();
});

describe("volunteer view-as token", () => {
  it("accepts a live volunteer token and rejects a staff token, a missing exp, and an expired exp", () => {
    const value = live();
    expect(isVolunteerViewToken(JSON.parse(Buffer.from(value.split(".")[1], "base64url").toString()))).toBe(true);
    expect(isVolunteerViewToken({
      staff_id: "staff-1",
      actor_type: "impersonation",
      writes_blocked: true,
      exp: Math.floor(Date.now() / 1000) + 60,
    })).toBe(false);
    expect(isVolunteerViewToken({
      volunteer_id: "vol-1",
      actor_type: "impersonation",
      writes_blocked: true,
    })).toBe(false);
    expect(isVolunteerViewToken({
      volunteer_id: "vol-1",
      writes_blocked: true,
      exp: Math.floor(Date.now() / 1000) - 10,
    })).toBe(false);
  });

  it("stores the token and reads the volunteer name", () => {
    const value = live();
    expect(persistVolunteerView(value)).toBe(true);
    expect(window.sessionStorage.getItem(VOLUNTEER_VIEW_STORAGE_KEY)).toBe(value);
    expect(document.cookie).toContain(VOLUNTEER_VIEW_COOKIE);
    expect(readActiveVolunteerView()).toEqual({ token: value, name: "Amina Khan" });
  });

  it("drops an expired stored token", () => {
    const expired = token({
      volunteer_id: "vol-1",
      volunteer_name: "Amina Khan",
      writes_blocked: true,
      exp: Math.floor(Date.now() / 1000) - 10,
    });
    window.sessionStorage.setItem(VOLUNTEER_VIEW_STORAGE_KEY, expired);
    expect(readActiveVolunteerView()).toBeNull();
    expect(window.sessionStorage.getItem(VOLUNTEER_VIEW_STORAGE_KEY)).toBeNull();
  });

  it("prefers the query handoff over a cookie", () => {
    const value = live();
    const params = new URLSearchParams({ yr_view_as: value });
    expect(volunteerViewTokenFromRequest({ searchParams: params, cookie: "not-a-token" })).toBe(value);
  });
});
