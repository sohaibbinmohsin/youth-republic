import { describe, it, expect, vi } from "vitest";
import {
  computeOpportunityStatus,
  getProgramStatusLabel,
  getApplicationStatusLabel,
  getOpportunityBadgeConfig,
  formatOpportunityDate,
  formatApplicationDeadlinePkt,
  formatInstantPkt,
  canAcceptApplications,
  isApplicationDeadlinePassed,
  isBeforeApplicationOpen,
  pktCalendarDate,
  isOpportunityLive,
  getOpportunityTier,
  isClosingSoon,
} from "./opportunityStatus";

describe("computeOpportunityStatus", () => {
  it("prefers a manual override over every date-derived status", () => {
    expect(computeOpportunityStatus({
      statusOverride: "closed", applicationOpenAt: null, applicationDeadline: null,
      activityStartAt: null, activityEndAt: null, deactivatedAt: null,
    })).toBe("closed");
  });

  it("is 'closed' once deactivated, with no override", () => {
    expect(computeOpportunityStatus({
      statusOverride: null, applicationOpenAt: null, applicationDeadline: null,
      activityStartAt: null, activityEndAt: null, deactivatedAt: "2026-01-01T00:00:00Z",
    })).toBe("closed");
  });

  it("is 'coming_soon' before applications open", () => {
    const future = new Date(Date.now() + 86400000).toISOString();
    expect(computeOpportunityStatus({
      statusOverride: null, applicationOpenAt: future, applicationDeadline: null,
      activityStartAt: null, activityEndAt: null, deactivatedAt: null,
    })).toBe("coming_soon");
  });

  it("is 'open' at the exact applications-open instant and 'coming_soon' before it", () => {
    const openAt = "2026-12-10T19:00:00.000Z";
    const inputs = {
      statusOverride: null,
      applicationOpenAt: openAt,
      applicationDeadline: null,
      activityStartAt: null,
      activityEndAt: null,
      deactivatedAt: null,
    };
    vi.spyOn(Date, "now").mockReturnValue(new Date(openAt).getTime());
    try {
      expect(computeOpportunityStatus(inputs)).toBe("open");
      expect(isBeforeApplicationOpen(openAt, new Date(openAt).getTime())).toBe(false);
      expect(canAcceptApplications({
        status: "open",
        applicationOpenAt: openAt,
        now: new Date(openAt).getTime(),
      })).toBe(true);
      vi.spyOn(Date, "now").mockReturnValue(new Date(openAt).getTime() - 1);
      expect(computeOpportunityStatus(inputs)).toBe("coming_soon");
      expect(canAcceptApplications({
        status: "open",
        applicationOpenAt: openAt,
        now: new Date(openAt).getTime() - 1,
      })).toBe(false);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("is 'open' with no other signal", () => {
    expect(computeOpportunityStatus({
      statusOverride: null, applicationOpenAt: null, applicationDeadline: null,
      activityStartAt: null, activityEndAt: null, deactivatedAt: null,
    })).toBe("open");
  });

  it("lets schedule dates close/progress/complete a drive when statusOverride is 'open'", () => {
    const now = new Date("2026-12-16T17:00:00Z").getTime();
    vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      expect(computeOpportunityStatus({
        statusOverride: "open",
        applicationOpenAt: null,
        applicationDeadline: "2026-12-15T18:59:00.000Z",
        activityStartAt: null,
        activityEndAt: null,
        deactivatedAt: null,
      })).toBe("closed");

      expect(computeOpportunityStatus({
        statusOverride: "open",
        applicationOpenAt: null,
        applicationDeadline: "2026-12-15T18:59:00.000Z",
        activityStartAt: "2026-12-15T19:00:00.000Z",
        activityEndAt: "2026-12-17T18:59:00.000Z",
        deactivatedAt: null,
      })).toBe("in_progress");

      expect(computeOpportunityStatus({
        statusOverride: "open",
        applicationOpenAt: null,
        applicationDeadline: "2026-12-15T18:59:00.000Z",
        activityStartAt: "2026-12-15T19:00:00.000Z",
        activityEndAt: "2026-12-16T16:00:00.000Z",
        deactivatedAt: null,
      })).toBe("completed");
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe("isOpportunityLive", () => {
  it("returns true only for in_progress status", () => {
    expect(isOpportunityLive("in_progress")).toBe(true);
    expect(isOpportunityLive("open")).toBe(false);
    expect(isOpportunityLive("coming_soon")).toBe(false);
    expect(isOpportunityLive("completed")).toBe(false);
    expect(isOpportunityLive("closed")).toBe(false);
    expect(isOpportunityLive(null)).toBe(false);
  });
});

describe("getOpportunityBadgeConfig", () => {
  it("returns 'Applications Open' with positive pill style for open status", () => {
    expect(getOpportunityBadgeConfig("open")).toEqual({
      label: "Applications Open",
      pillClass: "pill--pos",
    });
  });

  it("returns 'Coming Soon' with pending pill style for coming_soon status", () => {
    expect(getOpportunityBadgeConfig("coming_soon")).toEqual({
      label: "Coming Soon",
      pillClass: "pill--pend",
    });
  });

  it("returns 'Drive Completed' with completed pill style for completed status", () => {
    expect(getOpportunityBadgeConfig("completed")).toEqual({
      label: "Drive Completed",
      pillClass: "pill--comp",
    });
  });

  it("returns 'Closing Soon' for closing_soon status or near deadline", () => {
    expect(getOpportunityBadgeConfig("closing_soon")).toEqual({
      label: "Closing Soon",
      pillClass: "pill--pend",
    });
    expect(getOpportunityBadgeConfig("open", true, true)).toEqual({
      label: "Closing Soon",
      pillClass: "pill--pend",
    });
  });

  it("returns 'Applications Closed' with neutral pill style for in_progress and closed status", () => {
    expect(getOpportunityBadgeConfig("in_progress")).toEqual({
      label: "Applications Closed",
      pillClass: "pill--neu",
    });
    expect(getOpportunityBadgeConfig("in_progress", false)).toEqual({
      label: "Applications Closed",
      pillClass: "pill--neu",
    });
    expect(getOpportunityBadgeConfig("closed")).toEqual({
      label: "Applications Closed",
      pillClass: "pill--neu",
    });
    expect(getOpportunityBadgeConfig(null)).toEqual({
      label: "Applications Closed",
      pillClass: "pill--neu",
    });
  });

  it("returns 'Applications Open' with positive pill style for in_progress when accepting applications", () => {
    expect(getOpportunityBadgeConfig("in_progress", true)).toEqual({
      label: "Applications Open",
      pillClass: "pill--pos",
    });
  });
});

describe("formatApplicationDeadlinePkt", () => {
  it("formats 23:59 Asia/Karachi with the time and PKT", () => {
    expect(formatApplicationDeadlinePkt("2026-12-14T18:59:00.000Z")).toBe("14 Dec 2026, 11:59 PM PKT");
  });

  it("uses Pakistan's calendar date when it differs from UTC", () => {
    expect(formatApplicationDeadlinePkt("2026-12-14T20:00:00.000Z")).toBe("15 Dec 2026, 1:00 AM PKT");
  });
});

describe("application deadline close instant", () => {
  const deadline = "2026-12-14T18:59:00.000Z";
  const atDeadline = Date.parse(deadline);

  it("stays open at 11:59 PM PKT and closes on the next millisecond", () => {
    expect(isApplicationDeadlinePassed(deadline, atDeadline)).toBe(false);
    expect(isApplicationDeadlinePassed(deadline, atDeadline + 1)).toBe(true);

    const inputs = {
      statusOverride: null,
      applicationOpenAt: null,
      applicationDeadline: deadline,
      activityStartAt: null,
      activityEndAt: null,
      deactivatedAt: null,
    };
    vi.spyOn(Date, "now").mockReturnValue(atDeadline);
    try {
      expect(computeOpportunityStatus(inputs)).toBe("open");
      vi.spyOn(Date, "now").mockReturnValue(atDeadline + 1);
      expect(computeOpportunityStatus(inputs)).toBe("closed");
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("keeps the exact deadline instant in the accepting tier", () => {
    expect(getOpportunityTier({ computedStatus: "open", applicationDeadline: deadline }, atDeadline)).toBe(1);
    expect(getOpportunityTier({ computedStatus: "in_progress", applicationDeadline: deadline }, atDeadline)).toBe(1);
    expect(getOpportunityTier({ computedStatus: "in_progress", applicationDeadline: deadline }, atDeadline + 1)).toBe(3);
  });
});

describe("formatOpportunityDate", () => {
  const BASE_TIME = new Date("2026-10-01T12:00:00Z").getTime();

  it("shows the deadline time in PKT when it is the next day", () => {
    const tomorrowDeadline = new Date("2026-10-02T18:00:00Z").toISOString();
    expect(formatOpportunityDate({
      computedStatus: "open",
      applicationDeadline: tomorrowDeadline,
    }, BASE_TIME)).toBe("2 Oct 2026, 11:00 PM PKT");
  });

  it("shows the deadline time in PKT when it is a few days away", () => {
    const threeDaysDeadline = new Date("2026-10-04T12:00:00Z").toISOString();
    expect(formatOpportunityDate({
      computedStatus: "open",
      applicationDeadline: threeDaysDeadline,
    }, BASE_TIME)).toBe("4 Oct 2026, 5:00 PM PKT");
  });

  it("formats 'Opens in 3 days' when coming soon and opening in 3 days", () => {
    const threeDaysOpen = new Date("2026-10-04T12:00:00Z").toISOString();
    expect(formatOpportunityDate({
      computedStatus: "coming_soon",
      applicationOpenAt: threeDaysOpen,
    }, BASE_TIME)).toBe("Opens in 3 days");
  });

  it("formats full date with year and PKT time when deadline is further out", () => {
    expect(formatOpportunityDate({
      computedStatus: "open",
      applicationDeadline: "2026-10-12T18:00:00Z",
    }, BASE_TIME)).toBe("12 Oct 2026, 11:00 PM PKT");
  });

  it("shows the applications-open time in PKT when the date is further out", () => {
    expect(formatOpportunityDate({
      computedStatus: "coming_soon",
      applicationOpenAt: "2026-12-17T19:00:00.000Z",
    }, new Date("2026-12-01T12:00:00Z").getTime())).toBe("18 Dec 2026, 12:00 AM PKT");
  });

  it("shows the drive end time in PKT when the drive is completed", () => {
    expect(formatOpportunityDate({
      computedStatus: "completed",
      activityEndAt: "2026-12-20T18:59:59.000Z",
    }, BASE_TIME)).toBe("20 Dec 2026, 11:59 PM PKT");
  });

  it("formats 12:00 AM PKT and keeps the PKT calendar date", () => {
    expect(formatInstantPkt("2026-12-13T19:00:00.000Z")).toBe("14 Dec 2026, 12:00 AM PKT");
    expect(pktCalendarDate("2026-12-13T19:00:00.000Z")).toBe("2026-12-14");
  });

  it("formats past deadline with PKT time for closed status", () => {
    expect(formatOpportunityDate({
      computedStatus: "closed",
      applicationDeadline: "2026-09-09T18:00:00Z",
    }, BASE_TIME)).toBe("9 Sep 2026, 11:00 PM PKT");
  });
});

describe("getOpportunityTier", () => {
  const BASE_TIME = 1757200000000; // Fixed timestamp for reproducible tests

  it("assigns Tier 1 to opportunities with applications open", () => {
    // Open without deadline
    expect(getOpportunityTier({ computedStatus: "open", applicationDeadline: null }, BASE_TIME)).toBe(1);
    // Open with future deadline
    expect(getOpportunityTier({
      computedStatus: "open",
      applicationDeadline: new Date(BASE_TIME + 86400000).toISOString(),
    }, BASE_TIME)).toBe(1);
    // In progress with future deadline (accepting applications)
    expect(getOpportunityTier({
      computedStatus: "in_progress",
      applicationDeadline: new Date(BASE_TIME + 86400000).toISOString(),
    }, BASE_TIME)).toBe(1);
  });

  it("assigns Tier 2 to opportunities with coming_soon", () => {
    expect(getOpportunityTier({ computedStatus: "coming_soon" }, BASE_TIME)).toBe(2);
  });

  it("assigns Tier 3 to opportunities in_progress with applications closed", () => {
    // In progress with passed deadline
    expect(getOpportunityTier({
      computedStatus: "in_progress",
      applicationDeadline: new Date(BASE_TIME - 86400000).toISOString(),
    }, BASE_TIME)).toBe(3);
    // In progress with no deadline
    expect(getOpportunityTier({
      computedStatus: "in_progress",
      applicationDeadline: null,
    }, BASE_TIME)).toBe(3);
  });

  it("assigns Tier 4 to closed opportunities", () => {
    expect(getOpportunityTier({ computedStatus: "closed" }, BASE_TIME)).toBe(4);
  });

  it("assigns Tier 5 to completed drives", () => {
    expect(getOpportunityTier({ computedStatus: "completed" }, BASE_TIME)).toBe(5);
  });
});

describe("isClosingSoon", () => {
  const BASE_TIME = 1757200000000;
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  it("returns true for open opportunities with deadline within 5 days", () => {
    const deadline2Days = new Date(BASE_TIME + 2 * ONE_DAY_MS).toISOString();
    expect(isClosingSoon({ computedStatus: "open", applicationDeadline: deadline2Days }, BASE_TIME)).toBe(true);

    const deadline5Days = new Date(BASE_TIME + 5 * ONE_DAY_MS).toISOString();
    expect(isClosingSoon({ computedStatus: "open", applicationDeadline: deadline5Days }, BASE_TIME)).toBe(true);
  });

  it("returns true for in_progress opportunities with deadline within 5 days", () => {
    const deadline3Days = new Date(BASE_TIME + 3 * ONE_DAY_MS).toISOString();
    expect(isClosingSoon({ computedStatus: "in_progress", applicationDeadline: deadline3Days }, BASE_TIME)).toBe(true);
  });

  it("returns false if deadline is more than 5 days away", () => {
    const deadline6Days = new Date(BASE_TIME + 6 * ONE_DAY_MS).toISOString();
    expect(isClosingSoon({ computedStatus: "open", applicationDeadline: deadline6Days }, BASE_TIME)).toBe(false);
  });

  it("returns false if deadline has already passed", () => {
    const pastDeadline = new Date(BASE_TIME - 1000).toISOString();
    expect(isClosingSoon({ computedStatus: "open", applicationDeadline: pastDeadline }, BASE_TIME)).toBe(false);
  });

  it("returns false if there is no deadline", () => {
    expect(isClosingSoon({ computedStatus: "open", applicationDeadline: null }, BASE_TIME)).toBe(false);
    expect(isClosingSoon({ computedStatus: "open", applicationDeadline: undefined }, BASE_TIME)).toBe(false);
  });

  it("returns false for completed, closed, or coming_soon opportunities even if deadline is <= 5 days", () => {
    const deadline2Days = new Date(BASE_TIME + 2 * ONE_DAY_MS).toISOString();
    expect(isClosingSoon({ computedStatus: "completed", applicationDeadline: deadline2Days }, BASE_TIME)).toBe(false);
    expect(isClosingSoon({ computedStatus: "closed", applicationDeadline: deadline2Days }, BASE_TIME)).toBe(false);
    expect(isClosingSoon({ computedStatus: "coming_soon", applicationDeadline: deadline2Days }, BASE_TIME)).toBe(false);
  });
});



