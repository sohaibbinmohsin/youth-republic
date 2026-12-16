import { render, screen, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import OpportunityDetailPage, { generateMetadata } from "./page";
import { fetchOpportunityServer } from "@/lib/opportunityDataServer";
import type { OpportunityDetailRow } from "@/lib/opportunityData";
import { previewRevision, toShareDrive } from "@/lib/og/shareCard";

vi.mock("@/lib/opportunityDataServer", () => ({
  fetchOpportunityServer: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: vi.fn(),
}));

describe("OpportunityDetailPage - Mobile Sticky Action Bar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it("renders mobile sticky action bar with single deadline date and apply link when accepting applications", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-01T12:00:00Z"));
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce({
      id: "opp-open",
      name: "Beach Cleanup",
      type: "environment",
      application_deadline: "2026-10-18T18:00:00Z",
      organizations: { name: "Green Crescent", brand_color: "#0B7A3B", logo_url: null },
    } as any);

    const jsx = await OpportunityDetailPage({ params: Promise.resolve({ id: "opp-open" }) });
    const { container } = render(jsx);

    const mobileBar = container.querySelector(".mobile-action-bar");
    expect(mobileBar).toBeInTheDocument();

    // Contains deadline label and single date hint
    expect(mobileBar).toHaveTextContent("Deadline");
    expect(mobileBar).toHaveTextContent("18 Oct 2026, 11:00 PM PKT");
    expect(container.querySelector(".facts")).toHaveTextContent("18 Oct 2026, 11:00 PM PKT");

    // Contains Apply button linking to /apply/opp-open
    const applyLink = mobileBar?.querySelector("a");
    expect(applyLink).toHaveAttribute("href", "/apply/opp-open");
    expect(applyLink).toHaveTextContent("Apply");
  });

  it("does NOT render mobile sticky action bar when applications are closed / deadline passed", async () => {
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce({
      id: "opp-closed",
      name: "Past Drive",
      type: "community",
      application_deadline: "2026-01-01T10:00:00Z", // Past date
      organizations: { name: "Rizq Trust", brand_color: "#8A7A10", logo_url: null },
    } as any);

    const jsx = await OpportunityDetailPage({ params: Promise.resolve({ id: "opp-closed" }) });
    const { container } = render(jsx);

    const mobileBar = container.querySelector(".mobile-action-bar");
    expect(mobileBar).toBeNull();
    expect(screen.getAllByText("Applications Closed").length).toBeGreaterThan(0);
  });

  it("keeps applications open until 11:59 PM PKT on the deadline date", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T07:42:00Z"));
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce({
      id: "soulfest",
      name: "Rizq at Soulfest: Community Partner Stall",
      type: "community",
      application_deadline: "2026-12-14T18:59:00.000Z",
      organizations: { name: "Rizq", brand_color: "#8A7A10", logo_url: null },
    } as unknown as OpportunityDetailRow);

    const jsx = await OpportunityDetailPage({ params: Promise.resolve({ id: "soulfest" }) });
    const { container } = render(jsx);

    const applyLinks = screen.getAllByRole("link", { name: "Apply" });
    expect(applyLinks.length).toBeGreaterThan(0);
    expect(applyLinks[0]).toHaveAttribute("href", "/apply/soulfest");
    expect(screen.queryByText("Applications Closed")).not.toBeInTheDocument();
    expect(container.querySelector(".facts")).toHaveTextContent("14 Dec 2026, 11:59 PM PKT");
    expect(container.querySelector(".mobile-action-bar")).toHaveTextContent("14 Dec 2026, 11:59 PM PKT");
    vi.useRealTimers();
  });

  it("shows PKT times for open, start, and end and keeps Soulfest accepting", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T09:00:00Z"));
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce({
      id: "soulfest",
      name: "Rizq at Soulfest: Community Partner Stall",
      type: "community",
      application_open_at: "2026-12-09T19:00:00.000Z",
      application_deadline: "2026-12-14T18:59:00.000Z",
      activity_start_at: "2026-12-17T19:00:00.000Z",
      activity_end_at: "2026-12-20T18:59:59.000Z",
      organizations: { name: "Rizq", brand_color: "#8A7A10", logo_url: null },
    } as unknown as OpportunityDetailRow);

    const jsx = await OpportunityDetailPage({ params: Promise.resolve({ id: "soulfest" }) });
    const { container } = render(jsx);
    const facts = container.querySelector(".facts") as HTMLElement;

    expect(screen.getAllByRole("link", { name: "Apply" }).length).toBeGreaterThan(0);
    expect(screen.queryByText("Applications Closed")).not.toBeInTheDocument();
    expect(within(facts).getByText("14 Dec 2026, 11:59 PM PKT")).toBeInTheDocument();
    expect(within(facts).getByText("18 Dec 2026, 12:00 AM PKT")).toBeInTheDocument();
    expect(within(facts).getByText("20 Dec 2026, 11:59 PM PKT")).toBeInTheDocument();
    expect(within(facts).getByText("Activity ends")).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("shows the applications-open time in PKT before the drive opens", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce({
      id: "soon",
      name: "Campus Drive",
      type: "community",
      application_open_at: "2026-12-13T19:00:00.000Z",
      organizations: { name: "Rizq", brand_color: "#8A7A10", logo_url: null },
    } as unknown as OpportunityDetailRow);

    const jsx = await OpportunityDetailPage({ params: Promise.resolve({ id: "soon" }) });
    render(jsx);

    expect(screen.getByText("Applications Open Soon")).toBeInTheDocument();
    expect(screen.getAllByText("14 Dec 2026, 12:00 AM PKT").length).toBeGreaterThan(0);
    expect(screen.getByText("Applications open on 14 Dec 2026, 12:00 AM PKT.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Apply" })).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it("closes applications once 11:59 PM PKT on the deadline date has passed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T18:59:00.001Z"));
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce({
      id: "soulfest",
      name: "Rizq at Soulfest: Community Partner Stall",
      type: "community",
      application_deadline: "2026-12-14T18:59:00.000Z",
      organizations: { name: "Rizq", brand_color: "#8A7A10", logo_url: null },
    } as unknown as OpportunityDetailRow);

    const jsx = await OpportunityDetailPage({ params: Promise.resolve({ id: "soulfest" }) });
    render(jsx);

    expect(screen.getAllByText("Applications Closed").length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Apply" })).not.toBeInTheDocument();
    expect(screen.getByText("14 Dec 2026, 11:59 PM PKT")).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("closes applications after the deadline even when status_override is 'open'", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T17:00:00Z"));
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce({
      id: "bulcathon",
      name: "BULCATHON 2026",
      type: "community",
      status_override: "open",
      application_deadline: "2026-12-15T18:59:00.000Z",
      activity_start_at: "2026-12-18T19:00:00.000Z",
      organizations: { name: "Rizq", brand_color: "#8A7A10", logo_url: null },
    } as unknown as OpportunityDetailRow);

    const jsx = await OpportunityDetailPage({ params: Promise.resolve({ id: "bulcathon" }) });
    render(jsx);

    expect(screen.getAllByText("Applications Closed").length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Apply" })).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe("OpportunityDetailPage key details", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lists every city under Cities and keeps a single city under City", async () => {
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce({
      id: "opp-cities",
      name: "Ramazan Dastarkhawan",
      type: "community",
      city: "Lahore, Karachi, Islamabad",
      location: "Lahore, Karachi, Islamabad · Community Hall",
      venue: "Community Hall",
      is_online: false,
      organizations: { name: "Rizq", brand_color: "#8A7A10", logo_url: null },
    } as any);

    const many = await OpportunityDetailPage({ params: Promise.resolve({ id: "opp-cities" }) });
    const { unmount } = render(many);
    const facts = document.querySelector(".facts") as HTMLElement;
    expect(within(facts).getByText("Cities")).toBeInTheDocument();
    expect(within(facts).getByText("Lahore, Karachi, Islamabad")).toBeInTheDocument();
    expect(within(facts).queryByText("Multiple cities")).not.toBeInTheDocument();
    expect(document.querySelector(".detail__meta")).toHaveTextContent("Multiple cities");
    unmount();

    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce({
      id: "opp-one",
      name: "Beach Cleanup",
      type: "environment",
      city: "Karachi",
      location: "Karachi",
      is_online: false,
      organizations: { name: "Green Crescent", brand_color: "#0B7A3B", logo_url: null },
    } as any);

    const one = await OpportunityDetailPage({ params: Promise.resolve({ id: "opp-one" }) });
    render(one);
    const oneFacts = document.querySelector(".facts") as HTMLElement;
    expect(within(oneFacts).getByText("City")).toBeInTheDocument();
    expect(within(oneFacts).getByText("Karachi")).toBeInTheDocument();
  });
});

describe("OpportunityDetailPage share metadata", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://youthrepublic.themohsinproject.org");
  });

  it("puts per-drive Open Graph, Twitter, and canonical tags on the public page", async () => {
    const row = {
      id: "opp-open",
      name: "Beach Cleanup Weekend",
      type: "environment",
      description: "Clear the shoreline and sort recyclables with the local chapter.",
      cover_image_url: "https://yr-assets.themohsinproject.org/opportunity_covers/a/b.webp",
      organizations: { name: "Green Crescent" },
    };
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce(row as OpportunityDetailRow);

    const meta = await generateMetadata({ params: Promise.resolve({ id: "opp-open" }) });
    const imageUrl = `https://youthrepublic.themohsinproject.org/opportunities/opp-open/og/${previewRevision(toShareDrive(row))}`;

    expect(meta.description).toBe(row.description);
    expect(meta.alternates).toMatchObject({
      canonical: "https://youthrepublic.themohsinproject.org/opportunities/opp-open",
    });
    expect(meta.openGraph).toMatchObject({
      title: "Beach Cleanup Weekend",
      description: row.description,
      url: "https://youthrepublic.themohsinproject.org/opportunities/opp-open",
      images: [{ url: imageUrl, width: 1200, height: 630 }],
    });
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Beach Cleanup Weekend",
      description: row.description,
      images: [imageUrl],
    });
    const serialized = JSON.stringify(meta);
    expect(serialized).not.toContain("application_form");
    expect(serialized).not.toContain("created_by");
    expect(serialized).not.toContain("chapter_id");
  });

  it("returns empty metadata when the drive is not public", async () => {
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce(null);
    const meta = await generateMetadata({ params: Promise.resolve({ id: "missing" }) });
    expect(meta).toEqual({});
  });
});

describe("OpportunityDetailPage cover", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps the home poster under a cover so a failed image cannot show a broken icon", async () => {
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce({
      id: "opp-funfair",
      name: "Funfair Fundraising",
      type: "environment",
      cover_image_url: "https://assets.yr.org/opportunity_covers/funfair/missing.webp",
      organizations: { name: "Green Crescent", brand_color: "#0B7A3B", logo_url: null },
    } as unknown as OpportunityDetailRow);

    const jsx = await OpportunityDetailPage({ params: Promise.resolve({ id: "opp-funfair" }) });
    const { container } = render(jsx);
    const frame = container.querySelector(".detail-cover__frame") as HTMLElement;

    expect(frame.querySelector("img")).toBeNull();
    expect(frame.querySelector(".duotone-poster.env")).toBeInTheDocument();
    const photo = frame.querySelector(".detail-cover__photo") as HTMLElement;
    expect(photo).toHaveAttribute("role", "img");
    expect(photo).toHaveAttribute("aria-label", "Funfair Fundraising");
    expect(photo.style.backgroundImage).toContain("funfair/missing.webp");
    expect(container.querySelector(".detail-cover__top-tag")).toHaveTextContent("Environment");
    expect(container.querySelector(".detail-cover__org-badge")).toHaveTextContent("Green Crescent");
    expect(screen.getByRole("heading", { name: "Funfair Fundraising" })).toBeInTheDocument();
  });

  it("shows only the home poster when a drive has no cover", async () => {
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce({
      id: "opp-plain",
      name: "Beach Cleanup",
      type: "environment",
      cover_image_url: "  ",
      organizations: { name: "Green Crescent", brand_color: "#0B7A3B", logo_url: null },
    } as unknown as OpportunityDetailRow);

    const jsx = await OpportunityDetailPage({ params: Promise.resolve({ id: "opp-plain" }) });
    const { container } = render(jsx);
    const frame = container.querySelector(".detail-cover__frame") as HTMLElement;
    expect(frame.querySelector(".duotone-poster.env")).toBeInTheDocument();
    expect(frame.querySelector(".detail-cover__photo")).toBeNull();
    expect(frame.querySelector("img")).toBeNull();
  });

  it("shows chapter name and logo instead of org name and logo when posted by a chapter", async () => {
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce({
      id: "opp-chapter",
      name: "Campus Cleanup",
      type: "environment",
      cover_image_url: null,
      chapter_id: "ch-1",
      organizations: { id: "org-1", name: "Green Crescent", brand_color: "#0B7A3B", logo_url: "https://assets.yr.org/logos/org.png" },
      chapter: { id: "ch-1", name: "NUST Chapter", logo_url: "https://assets.yr.org/logos/nust.png", about: "NUST chapter bio" },
    } as unknown as OpportunityDetailRow);

    const jsx = await OpportunityDetailPage({ params: Promise.resolve({ id: "opp-chapter" }) });
    const { container } = render(jsx);
    expect(container.querySelector(".detail-cover__org-badge")).toHaveTextContent("NUST Chapter");
    const layoverImg = container.querySelector(".detail-cover__avatar") as HTMLImageElement;
    expect(layoverImg.getAttribute("src")).toBe("https://assets.yr.org/logos/nust.png");
    expect(screen.getByRole("heading", { name: "About NUST Chapter" })).toBeInTheDocument();
    expect(screen.getByText("NUST chapter bio")).toBeInTheDocument();
  });
});
