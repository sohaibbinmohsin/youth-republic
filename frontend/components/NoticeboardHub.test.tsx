import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NoticeboardHub, type OpportunityItem } from "./NoticeboardHub";

describe("NoticeboardHub", () => {
  const FIXED_NOW = new Date("2026-09-07T12:00:00Z").getTime();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const sampleOpportunities: OpportunityItem[] = [
    {
      id: "opp-completed",
      name: "Completed Beach Cleanup",
      type: "environment",
      location: "Karachi",
      organizationId: "org-1",
      organizationName: "Green Crescent",
      computedStatus: "completed",
      createdAt: "2026-09-06T10:00:00Z",
    },
    {
      id: "opp-in-progress-closed",
      name: "Flood Relief Kitchen (In Progress - Closed)",
      type: "community",
      location: "Lahore",
      organizationId: "org-2",
      organizationName: "Rizq",
      computedStatus: "in_progress",
      applicationDeadline: "2026-09-05T12:00:00Z", // Deadline passed
      createdAt: "2026-09-05T10:00:00Z",
    },
    {
      id: "opp-coming-soon",
      name: "Winter Blanket Drive (Coming Soon)",
      type: "community",
      location: "Islamabad",
      organizationId: "org-2",
      organizationName: "Rizq",
      computedStatus: "coming_soon",
      createdAt: "2026-09-04T10:00:00Z",
    },
    {
      id: "opp-open-older",
      name: "Health Camp Older (Open)",
      type: "health",
      location: "Rawalpindi",
      organizationId: "org-3",
      organizationName: "Sehat First",
      computedStatus: "open",
      createdAt: "2026-09-01T10:00:00Z",
    },
    {
      id: "opp-open-newer",
      name: "Education Mentorship Newer (Open)",
      type: "education",
      location: "Lahore",
      organizationId: "org-4",
      organizationName: "Read Foundation",
      computedStatus: "open",
      createdAt: "2026-09-03T10:00:00Z",
    },
    {
      id: "opp-closing-2days",
      name: "Blood Drive Closing in 2 Days",
      type: "health",
      location: "Karachi",
      organizationId: "org-3",
      organizationName: "Sehat First",
      computedStatus: "open",
      applicationDeadline: new Date(FIXED_NOW + 2 * 24 * 60 * 60 * 1000).toISOString(),
      createdAt: "2026-09-02T10:00:00Z",
    },
    {
      id: "opp-closing-4days",
      name: "Food Packing Closing in 4 Days",
      type: "community",
      location: "Lahore",
      organizationId: "org-2",
      organizationName: "Rizq",
      computedStatus: "open",
      applicationDeadline: new Date(FIXED_NOW + 4 * 24 * 60 * 60 * 1000).toISOString(),
      createdAt: "2026-09-02T12:00:00Z",
    },
  ];

  it("sorts by Newest following the specified status tier priority", () => {
    render(<NoticeboardHub initialOpportunities={sampleOpportunities} />);

    // Query all rendered card titles (h3 elements)
    const headings = screen.getAllByRole("heading", { level: 3 });
    const titles = headings.map((h) => h.textContent?.trim());

    // Tier 1: Applications open (sorted by createdAt desc among them)
    // 1. opp-open-newer (2026-09-03)
    // 2. opp-closing-4days (2026-09-02T12:00:00Z)
    // 3. opp-closing-2days (2026-09-02T10:00:00Z)
    // 4. opp-open-older (2026-09-01)
    // Tier 2: Coming soon
    // 5. opp-coming-soon
    // Tier 3: In progress with applications closed
    // 6. opp-in-progress-closed
    // Tier 5: Drive completed
    // 7. opp-completed
    expect(titles[0]).toBe("Education Mentorship Newer (Open)");
    expect(titles[1]).toBe("Food Packing Closing in 4 Days");
    expect(titles[2]).toBe("Blood Drive Closing in 2 Days");
    expect(titles[3]).toBe("Health Camp Older (Open)");
    expect(titles[4]).toBe("Winter Blanket Drive (Coming Soon)");
    expect(titles[5]).toBe("Flood Relief Kitchen (In Progress - Closed)");
    expect(titles[6]).toBe("Completed Beach Cleanup");
  });

  it("places an opportunity with computedStatus 'open' and a passed deadline in the closed tier before completed drives", () => {
    const opps: OpportunityItem[] = [
      {
        id: "opp-completed",
        name: "Completed Drive",
        type: "community",
        location: "Lahore",
        organizationId: "org-1",
        organizationName: "Rizq",
        computedStatus: "completed",
        createdAt: "2026-09-06T10:00:00Z",
      },
      {
        id: "opp-open-expired",
        name: "Expired Open Override Drive",
        type: "community",
        location: "Lahore",
        organizationId: "org-1",
        organizationName: "Rizq",
        computedStatus: "open",
        applicationDeadline: "2026-09-05T12:00:00Z",
        createdAt: "2026-09-04T10:00:00Z",
      },
    ];

    render(<NoticeboardHub initialOpportunities={opps} />);
    const titles = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent?.trim());
    expect(titles).toEqual(["Expired Open Override Drive", "Completed Drive"]);
  });

  it("filters to only opportunities closing in < 5 days when Closing soon sort is selected, ordered by closest deadline first", () => {
    render(<NoticeboardHub initialOpportunities={sampleOpportunities} />);

    const sortSelect = screen.getByLabelText("Sort");
    fireEvent.change(sortSelect, { target: { value: "closing_soon" } });

    const headings = screen.getAllByRole("heading", { level: 3 });
    const titles = headings.map((h) => h.textContent?.trim());

    // Only opp-closing-2days and opp-closing-4days qualify
    expect(titles).toHaveLength(2);
    // Closest deadline first (2 days before 4 days)
    expect(titles[0]).toBe("Blood Drive Closing in 2 Days");
    expect(titles[1]).toBe("Food Packing Closing in 4 Days");

    // Results count should indicate closing soon count
    expect(screen.getByText("2 closing soon opportunities")).toBeInTheDocument();
  });

  it("filters to opportunities closing in < 5 days when Closing soon checkbox is selected in Status filter", () => {
    render(<NoticeboardHub initialOpportunities={sampleOpportunities} />);

    const closingSoonCheckbox = screen.getByRole("checkbox", { name: "Closing soon" });
    fireEvent.click(closingSoonCheckbox);

    const headings = screen.getAllByRole("heading", { level: 3 });
    const titles = headings.map((h) => h.textContent?.trim());

    expect(titles).toHaveLength(2);
    expect(titles).toContain("Blood Drive Closing in 2 Days");
    expect(titles).toContain("Food Packing Closing in 4 Days");
  });

  it("resets filters and restores Newest sort when Clear all is clicked", () => {
    render(<NoticeboardHub initialOpportunities={sampleOpportunities} />);

    const sortSelect = screen.getByLabelText("Sort") as HTMLSelectElement;
    fireEvent.change(sortSelect, { target: { value: "closing_soon" } });
    expect(sortSelect.value).toBe("closing_soon");

    const clearButton = screen.getByRole("button", { name: "Clear all" });
    fireEvent.click(clearButton);

    expect(sortSelect.value).toBe("newest");
    const headings = screen.getAllByRole("heading", { level: 3 });
    expect(headings).toHaveLength(7);
  });

  it("only renders organization filter options for organizations that have listed opportunities", () => {
    const opps: OpportunityItem[] = [
      {
        id: "opp-custom",
        name: "Community Drive",
        type: "community",
        location: "Lahore",
        organizationId: "org-custom",
        organizationName: "Rizq Trust",
        computedStatus: "open",
        createdAt: "2026-09-06T10:00:00Z",
      },
    ];

    render(<NoticeboardHub initialOpportunities={opps} />);

    // Should display Rizq Trust
    expect(screen.getByRole("checkbox", { name: "Rizq Trust" })).toBeInTheDocument();

    // Should NOT display old hardcoded defaults that have no listed opportunities
    expect(screen.queryByRole("checkbox", { name: "Rizq" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Green Crescent" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Sehat First" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Read Foundation" })).not.toBeInTheDocument();
  });

  it("orders filter headings with Status first, then Type, Organization, City, and Format", () => {
    render(<NoticeboardHub initialOpportunities={sampleOpportunities} />);

    const filterHeadings = screen.getAllByRole("heading", { level: 4 });
    const headingTexts = filterHeadings.map((h) => h.textContent?.trim());

    expect(headingTexts).toEqual(["Status", "Type", "Organization", "City", "Format"]);
  });

  it("renders Live pill for in-progress drives", () => {
    render(<NoticeboardHub initialOpportunities={sampleOpportunities} />);

    const livePills = screen.getAllByText("Live");
    expect(livePills.length).toBeGreaterThan(0);
    expect(livePills[0]).toHaveClass("live-pill");
    expect(livePills[0]).toHaveAttribute("title", "Drive in progress");
  });

  it("lists each city once and groups a City - Venue drive under that city", () => {
    const opps: OpportunityItem[] = [
      {
        id: "opp-khi",
        name: "Beach Cleanup",
        type: "environment",
        location: "Karachi",
        city: "Karachi",
        organizationId: "org-1",
        organizationName: "Green Crescent",
        computedStatus: "open",
        createdAt: "2026-09-06T10:00:00Z",
      },
      {
        id: "opp-khi-venue",
        name: "School Chapter Drive",
        type: "education",
        location: "Karachi - The City School PAF Chapter",
        city: "Karachi - The City School PAF Chapter",
        organizationId: "org-1",
        organizationName: "Green Crescent",
        computedStatus: "open",
        createdAt: "2026-09-06T09:00:00Z",
      },
      {
        id: "opp-lhe-venue",
        name: "Aitchison Reading Circle",
        type: "education",
        location: "Lahore - Aitchison Chapter",
        city: null,
        organizationId: "org-2",
        organizationName: "Rizq",
        computedStatus: "open",
        createdAt: "2026-09-06T08:00:00Z",
      },
    ];

    render(<NoticeboardHub initialOpportunities={opps} />);

    const cityCheckbox = (name: string) =>
      screen.queryAllByRole("checkbox", { name: (accessibleName) => accessibleName === name });

    expect(cityCheckbox("Karachi")).toHaveLength(1);
    expect(cityCheckbox("Lahore")).toHaveLength(1);
    expect(cityCheckbox("Karachi - The City School PAF Chapter")).toHaveLength(0);
    expect(cityCheckbox("Lahore - Aitchison Chapter")).toHaveLength(0);
    expect(cityCheckbox("The City School PAF Chapter")).toHaveLength(0);
    expect(cityCheckbox("Aitchison Chapter")).toHaveLength(0);

    // The card location line still shows the stored location, not the filter city.
    expect(screen.getByText("Karachi - The City School PAF Chapter")).toBeInTheDocument();
    expect(screen.getByText("Lahore - Aitchison Chapter")).toBeInTheDocument();

    fireEvent.click(cityCheckbox("Karachi")[0]);

    expect(screen.getByRole("heading", { level: 3, name: "Beach Cleanup" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "School Chapter Drive" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 3, name: "Aitchison Reading Circle" })).not.toBeInTheDocument();
  });

  it("matches a multi-city drive against each of its cities", () => {
    const opps: OpportunityItem[] = [
      {
        id: "opp-many",
        name: "Ramazan Dastarkhawan",
        type: "community",
        location: "Lahore, Karachi, Islamabad",
        city: "Lahore, Karachi, Islamabad",
        organizationId: "org-1",
        organizationName: "Green Crescent",
        computedStatus: "open",
        createdAt: "2026-09-06T10:00:00Z",
      },
      {
        id: "opp-murree",
        name: "Murree Planting",
        type: "environment",
        location: "Murree",
        city: "Murree",
        organizationId: "org-2",
        organizationName: "Rizq",
        computedStatus: "open",
        createdAt: "2026-09-06T09:00:00Z",
      },
    ];

    render(<NoticeboardHub initialOpportunities={opps} />);

    const cityCheckbox = (name: string) =>
      screen.queryAllByRole("checkbox", { name: (accessibleName) => accessibleName === name });

    expect(cityCheckbox("Lahore, Karachi, Islamabad")).toHaveLength(0);
    expect(cityCheckbox("Lahore")).toHaveLength(1);
    expect(cityCheckbox("Karachi")).toHaveLength(1);

    fireEvent.click(cityCheckbox("Karachi")[0]);

    expect(screen.getByRole("heading", { level: 3, name: "Ramazan Dastarkhawan" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 3, name: "Murree Planting" })).not.toBeInTheDocument();
  });

  it("prioritizes main-org open and coming-soon drives ahead of chapter drives while keeping closed/completed drives at the end", () => {
    const opps: OpportunityItem[] = [
      {
        id: "main-completed",
        name: "Main Completed Drive",
        type: "community",
        location: "Lahore",
        organizationId: "org-1",
        organizationName: "Rizq",
        computedStatus: "completed",
        createdAt: "2026-09-07T10:00:00Z",
      },
      {
        id: "main-closed",
        name: "Main Closed Drive",
        type: "community",
        location: "Lahore",
        organizationId: "org-1",
        organizationName: "Rizq",
        computedStatus: "closed",
        createdAt: "2026-09-07T09:00:00Z",
      },
      {
        id: "chapter-open",
        name: "Chapter Open Drive",
        type: "community",
        location: "Karachi",
        organizationId: "org-1",
        organizationName: "Rizq",
        chapterId: "chap-1",
        chapterName: "Rizq Karachi Chapter",
        computedStatus: "open",
        createdAt: "2026-09-07T08:00:00Z",
      },
      {
        id: "chapter-coming-soon",
        name: "Chapter Coming Soon Drive",
        type: "community",
        location: "Islamabad",
        organizationId: "org-1",
        organizationName: "Rizq",
        chapterId: "chap-2",
        chapterName: "Rizq Islamabad Chapter",
        computedStatus: "coming_soon",
        createdAt: "2026-09-07T07:00:00Z",
      },
      {
        id: "main-coming-soon",
        name: "Main Coming Soon Drive",
        type: "community",
        location: "Lahore",
        organizationId: "org-1",
        organizationName: "Rizq",
        computedStatus: "coming_soon",
        createdAt: "2026-09-06T06:00:00Z",
      },
      {
        id: "main-open",
        name: "Main Open Drive",
        type: "community",
        location: "Lahore",
        organizationId: "org-1",
        organizationName: "Rizq",
        computedStatus: "open",
        createdAt: "2026-09-05T05:00:00Z",
      },
    ];

    render(<NoticeboardHub initialOpportunities={opps} />);

    const titles = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent?.trim());
    expect(titles).toEqual([
      "Main Open Drive",
      "Main Coming Soon Drive",
      "Chapter Open Drive",
      "Chapter Coming Soon Drive",
      "Main Closed Drive",
      "Main Completed Drive",
    ]);
  });
});
