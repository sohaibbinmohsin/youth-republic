import { describe, expect, it } from "vitest";
import {
  isPubliclyShareableOpportunity,
  PRIVATE_OPPORTUNITY_COLUMNS,
  PUBLIC_OPPORTUNITY_SELECT,
} from "./publicOpportunity";

describe("public opportunity select", () => {
  it("includes the fields the share page and preview render", () => {
    expect(PUBLIC_OPPORTUNITY_SELECT).toContain("name");
    expect(PUBLIC_OPPORTUNITY_SELECT).toContain("description");
    expect(PUBLIC_OPPORTUNITY_SELECT).toContain("cover_image_url");
    expect(PUBLIC_OPPORTUNITY_SELECT).toContain("organizations(id, name, about, logo_url, brand_color)");
  });

  it("leaves staff-only columns out of the anonymous query", () => {
    for (const column of PRIVATE_OPPORTUNITY_COLUMNS) {
      expect(PUBLIC_OPPORTUNITY_SELECT.split(/[,\s()]+/)).not.toContain(column);
    }
  });
});

describe("isPubliclyShareableOpportunity", () => {
  it("shares published drives, including closed and completed ones", () => {
    expect(isPubliclyShareableOpportunity({ status_override: "open", deactivated_at: null })).toBe(true);
    expect(isPubliclyShareableOpportunity({ status_override: "completed", deactivated_at: null })).toBe(true);
    expect(isPubliclyShareableOpportunity({ status_override: null, deactivated_at: null })).toBe(true);
  });

  it("hides drafts, pending_approval, rejected, and deactivated drives", () => {
    expect(isPubliclyShareableOpportunity({ status_override: "draft", deactivated_at: null })).toBe(false);
    expect(isPubliclyShareableOpportunity({ status_override: "pending_approval", deactivated_at: null })).toBe(false);
    expect(isPubliclyShareableOpportunity({ status_override: "rejected", deactivated_at: null })).toBe(false);
    expect(isPubliclyShareableOpportunity({ status_override: "open", deactivated_at: "2026-01-01T00:00:00Z" })).toBe(false);
  });
});
