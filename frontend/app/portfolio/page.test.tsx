import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import PortfolioPage from "./page";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import * as edgeFunctions from "@/lib/edgeFunctions";
import { getIdentityDocumentOnFile, updateProfileField, updateSensitiveField } from "@/lib/edgeFunctions";

vi.mock("@/lib/supabase/browserClient");
vi.mock("@/lib/edgeFunctions", () => ({
  getIdentityDocumentOnFile: vi.fn().mockResolvedValue({ onFile: false, filename: null }),
  getVolunteerPortfolio: vi.fn().mockResolvedValue({ programmes: [] }),
  getAttachment: vi.fn(),
  updateProfileField: vi.fn().mockResolvedValue({ volunteerId: "vol-1" }),
  updateSensitiveField: vi.fn().mockResolvedValue({ volunteerId: "vol-1" }),
}));

interface Fixtures {
  volunteer: {
    id: string;
    full_name: string;
    city: string;
    province?: string | null;
    country?: string | null;
    gender?: string | null;
    institution?: string | null;
    created_at: string;
    profile_picture_url?: string | null;
    volunteer_code?: string;
    status?: string;
    identity_rejection_reason?: string | null;
    email?: string;
    phone?: string;
    dob?: string | null;
    id_doc_type?: string | null;
    id_doc_number?: string | null;
    degree_program?: string | null;
    emergency_contact?: { name: string; phone: string } | null;
    guardian_name?: string | null;
    guardian_contact?: string | null;
    guardian_consent_at?: string | null;
  } | null;
  totalVerifiedHours: number;
  chapterLink?: { chapters: { name: string } } | null;
  applications?: Array<{ id: string; opportunity_id?: string; status: string; opportunities: { id?: string; name: string; type?: string; location?: string; status_override?: string | null; application_open_at?: string | null; application_deadline?: string | null; activity_start_at?: string | null; activity_end_at?: string | null; deactivated_at?: string | null } | null; organizations?: { name: string } | null }>;
  activityHours?: Array<{
    id: string;
    role: string | null;
    activity_date: string;
    hours_submitted: number;
    hours_verified: number | null;
    verification_status: string;
    organization_id: string;
    opportunities: { name: string; type: string } | null;
    organizations: { name: string } | null;
  }>;
  completedParticipations?: Array<{ id: string; opportunities: { name: string } | null }>;
  participations?: Array<{
    id: string;
    status: string;
    organization_id: string;
    opportunities: { id: string; name: string } | null;
  }>;
}

function mockSupabase(f: Fixtures, emailConfirmedAt: string | null = null) {
  const session = {
    access_token: "t",
    user: { id: "auth-1", email: f.volunteer?.email, email_confirmed_at: emailConfirmedAt },
  };
  return {
    auth: { getSession: vi.fn().mockResolvedValue({ data: { session } }) },
    from(table: string) {
      if (table === "volunteers") {
        return { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: f.volunteer, error: null }) }) }) };
      }
      if (table === "volunteer_chapter_link") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: () => ({
                  maybeSingle: () => Promise.resolve({ data: f.chapterLink ?? null, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "chapter_team_members") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                limit: () => ({
                  maybeSingle: () => Promise.resolve({ data: null, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "applications") {
        return { select: () => ({ order: () => Promise.resolve({ data: f.applications ?? [], error: null }) }) };
      }
      if (table === "activity_hours") {
        return {
          select: () => ({
            eq: () => ({
              order: () => Promise.resolve({ data: f.activityHours ?? [], error: null }),
            }),
          }),
        };
      }
      if (table === "participation") {
        return {
          select: () => ({
            eq: (col: string, value: unknown) => {
              if (col === "status") {
                return Promise.resolve({ data: f.completedParticipations ?? [], error: null });
              }
              return Promise.resolve({ data: f.participations ?? [], error: null });
            },
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
    rpc: vi.fn().mockResolvedValue({ data: f.totalVerifiedHours, error: null }),
  };
}

describe("PortfolioPage", () => {
  beforeEach(() => {
    vi.mocked(getBrowserSupabaseClient).mockReset();
    vi.mocked(edgeFunctions.getVolunteerPortfolio).mockReset();
    vi.mocked(edgeFunctions.getVolunteerPortfolio).mockResolvedValue({ programmes: [] } as never);
    vi.mocked(edgeFunctions.getAttachment).mockReset();
    vi.mocked(getIdentityDocumentOnFile).mockReset();
    vi.mocked(getIdentityDocumentOnFile).mockResolvedValue({ onFile: false, filename: null });
  });

  it("[6] shows a profile summary block: name, city, institution, current chapter", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: { id: "vol-1", full_name: "Aisha Khan", city: "Lahore", institution: "LUMS", created_at: "2026-01-15T00:00:00Z" },
        totalVerifiedHours: 10,
        chapterLink: { chapters: { name: "North Chapter" } },
      }) as never,
    );

    render(<PortfolioPage />);

    expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
    expect(screen.getByText(/Lahore/)).toBeInTheDocument();
    expect(screen.getByText(/LUMS/)).toBeInTheDocument();
    expect(screen.getByText(/North Chapter/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload profile picture" })).toBeInTheDocument();
  });

  it("shows a rejected identity, the reason, and a prompt to upload a new document", async () => {
    const user = userEvent.setup();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: {
          id: "vol-1",
          full_name: "Aisha Khan",
          email: "aisha@example.com",
          phone: "03001234567",
          city: "Lahore",
          institution: "LUMS",
          created_at: "2026-01-15T00:00:00Z",
          status: "rejected",
          identity_rejection_reason: "The photo is blurry and the name is cut off.",
        },
        totalVerifiedHours: 0,
      }) as never,
    );

    render(<PortfolioPage />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Your identity document was rejected.");
    expect(screen.getByRole("alert")).toHaveTextContent("Reason: The photo is blurry and the name is cut off.");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Upload a new identity document and it will be submitted for verification.",
    );
    expect(screen.getByText("ID rejected")).toBeInTheDocument();
    expect(screen.queryByText("Verified")).not.toBeInTheDocument();
    expect(screen.queryByText("Verification pending")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Upload a new document" }));
    expect(screen.getByLabelText(/identity document/i)).toBeInTheDocument();
    expect(document.getElementById("portfolio-identity-document")).toBeInTheDocument();
    expect(screen.getAllByText(/your identity document was rejected/i).length).toBeGreaterThan(1);
    expect(screen.getAllByText(/the photo is blurry and the name is cut off/i).length).toBeGreaterThan(1);
  });

  it("scrolls to the rejected identity document when details is already open", async () => {
    const user = userEvent.setup();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: {
          id: "vol-1",
          full_name: "Aisha Khan",
          email: "aisha@example.com",
          phone: "03001234567",
          city: "Lahore",
          institution: "LUMS",
          created_at: "2026-01-15T00:00:00Z",
          status: "rejected",
          identity_rejection_reason: "The photo is blurry and the name is cut off.",
          dob: "1999-01-01",
        },
        totalVerifiedHours: 0,
      }) as never,
    );

    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;

    render(<PortfolioPage />);
    await user.click(await screen.findByRole("button", { name: /details/i }));
    const target = await screen.findByLabelText(/identity document/i);
    const card = document.getElementById("portfolio-identity-document");
    expect(card).toBeTruthy();
    scroll.mockClear();

    await user.click(screen.getByRole("button", { name: "Upload a new document" }));

    expect(scroll).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    expect(scroll.mock.contexts[0]).toBe(card);
    expect(target).toHaveFocus();
    expect(screen.getByRole("button", { name: /details/i })).toHaveAttribute("aria-current", "page");
  });

  it("renders profile picture in AvatarUpload if profile_picture_url is present", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: {
          id: "vol-1",
          full_name: "Aisha Khan",
          city: "Lahore",
          institution: "LUMS",
          created_at: "2026-01-15T00:00:00Z",
          profile_picture_url: "https://assets.youthrepublic.org/avatars/vol-1/avatar.png",
        },
        totalVerifiedHours: 10,
      }) as never,
    );

    render(<PortfolioPage />);

    expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
    const avatarImg = screen.getByAltText("Aisha Khan's avatar");
    expect(avatarImg).toHaveAttribute("src", "https://assets.youthrepublic.org/avatars/vol-1/avatar.png");
    expect(screen.getByRole("button", { name: "Upload profile picture" })).toBeInTheDocument();
  });

  it("omits extra dot after city when institution and chapter role are not assigned", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: {
          id: "vol-2",
          full_name: "Sohaib Bin Mohsin",
          volunteer_code: "YR-2026-000053",
          city: "Lahore",
          institution: null,
          created_at: "2026-09-01T00:00:00Z",
        },
        totalVerifiedHours: 5,
        chapterLink: null,
      }) as never,
    );

    render(<PortfolioPage />);

    expect(await screen.findByText("Sohaib Bin Mohsin")).toBeInTheDocument();
    const subElement = screen.getByText(/Lahore · Member since/);
    expect(subElement).toBeInTheDocument();
    expect(subElement.textContent).toContain("YR-2026-000053 · Lahore · Member since");
    expect(subElement.textContent).not.toContain(" · · ");
  });

  it("[5B] shows current and past applications with their statuses when clicking Applications tab", async () => {
    const user = userEvent.setup();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: { id: "vol-1", full_name: "Aisha Khan", city: "Lahore", institution: "LUMS", created_at: "2026-01-15T00:00:00Z" },
        totalVerifiedHours: 0,
        applications: [
          { id: "app-1", status: "pending_review", opportunities: { name: "Beach Cleanup", type: "environment", location: "Islamabad" } },
          { id: "app-2", status: "rejected", opportunities: { name: "Tree Plantation", type: "environment", location: "Murree" } },
        ],
      }) as never,
    );

    render(<PortfolioPage />);
    await waitFor(() => expect(screen.getByText("Aisha Khan")).toBeInTheDocument());

    const appsTab = screen.getByRole("button", { name: "Applications" });
    await user.click(appsTab);

    expect(await screen.findByText("Beach Cleanup")).toBeInTheDocument();
    expect(screen.getByText("Tree Plantation")).toBeInTheDocument();
    expect(screen.getByText("Pending review")).toBeInTheDocument();
    expect(screen.getByText("Not selected")).toBeInTheDocument();
  });

  it("shows draft applications with Draft status pill and resume button", async () => {
    const user = userEvent.setup();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: { id: "vol-1", full_name: "Aisha Khan", city: "Lahore", institution: "LUMS", created_at: "2026-01-15T00:00:00Z" },
        totalVerifiedHours: 0,
        applications: [
          {
            id: "app-draft-1",
            status: "draft",
            opportunities: { id: "opp-comm-1", name: "Community Kitchen", type: "community", location: "Islamabad" },
          },
        ],
      }) as never,
    );

    render(<PortfolioPage />);
    await waitFor(() => expect(screen.getByText("Aisha Khan")).toBeInTheDocument());

    const appsTab = screen.getByRole("button", { name: "Applications" });
    await user.click(appsTab);

    expect(await screen.findByText("Community Kitchen")).toBeInTheDocument();
    expect(screen.getByText("Draft")).toBeInTheDocument();
    const resumeLink = screen.getByRole("link", { name: "Resume" });
    expect(resumeLink).toBeInTheDocument();
    expect(resumeLink).toHaveAttribute("href", "/apply/opp-comm-1");
  });

  it("hides the Resume button and shows Applications closed for a draft whose opportunity is closed", async () => {
    const user = userEvent.setup();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: { id: "vol-1", full_name: "Aisha Khan", city: "Lahore", institution: "LUMS", created_at: "2026-01-15T00:00:00Z" },
        totalVerifiedHours: 0,
        applications: [
          {
            id: "app-draft-closed",
            status: "draft",
            opportunities: {
              id: "opp-closed-1",
              name: "Sports Gala 2026",
              type: "community",
              location: "Lahore",
              application_deadline: "2020-01-01T00:00:00Z",
            },
          },
        ],
      }) as never,
    );

    render(<PortfolioPage />);
    await waitFor(() => expect(screen.getByText("Aisha Khan")).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Applications" }));

    expect(await screen.findByText("Sports Gala 2026")).toBeInTheDocument();
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.getByText("Applications closed")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Resume" })).not.toBeInTheDocument();
  });

  it("hides city and shows 'Online' when application opportunity is online, and picks up browser drafts", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "yr_apply_draft_89942817-bbab-4490-980c-a62e47364206",
      JSON.stringify({ answers: { motivation: "Helping out" } }),
    );

    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: { id: "vol-1", full_name: "Aisha Khan", city: "Lahore", institution: "LUMS", created_at: "2026-01-15T00:00:00Z" },
        totalVerifiedHours: 0,
        applications: [
          {
            id: "app-online-1",
            status: "draft",
            opportunities: { id: "opp-online", name: "Digital Literacy Campaign", type: "education", location: "Islamabad", is_online: true } as any,
          },
        ],
      }) as never,
    );

    render(<PortfolioPage />);
    await waitFor(() => expect(screen.getByText("Aisha Khan")).toBeInTheDocument());

    const appsTab = screen.getByRole("button", { name: "Applications" });
    await user.click(appsTab);

    expect(await screen.findByText("Digital Literacy Campaign")).toBeInTheDocument();
    const onlineCard = screen.getByText("Digital Literacy Campaign").closest(".rowcard");
    expect(onlineCard).toHaveTextContent("Online");
    expect(onlineCard).not.toHaveTextContent("Islamabad");

    // Local storage draft should also appear
    const localDraftCard = screen.getByText("Riverbank Cleanup").closest(".rowcard");
    expect(localDraftCard).toBeInTheDocument();
    expect(localDraftCard).toHaveTextContent("Islamabad");
    localStorage.clear();
  });

  it("ignores browser drafts scoped to a different authUserId", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "yr_apply_draft_89942817-bbab-4490-980c-a62e47364206_other-user-999",
      JSON.stringify({ answers: { motivation: "Other user's draft" } }),
    );

    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: { id: "vol-1", full_name: "Aisha Khan", city: "Lahore", institution: "LUMS", created_at: "2026-01-15T00:00:00Z" },
        totalVerifiedHours: 0,
        applications: [],
      }) as never,
    );

    render(<PortfolioPage />);
    await waitFor(() => expect(screen.getByText("Aisha Khan")).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Applications" }));

    expect(screen.queryByText("Riverbank Cleanup")).not.toBeInTheDocument();
    localStorage.clear();
  });

  it("[6] shows programme cards and chronological activity sessions under Impact tab", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: { id: "vol-1", full_name: "Aisha Khan", city: "Lahore", institution: "LUMS", created_at: "2026-01-15T00:00:00Z" },
        totalVerifiedHours: 8,
        activityHours: [
          {
            id: "ah-1", role: "Volunteer Lead", activity_date: "2026-02-01",
            hours_submitted: 5, hours_verified: 5, verification_status: "verified",
            organization_id: "org-1", opportunities: { name: "Beach Cleanup", type: "environment" },
            organizations: { name: "Youth Republic" },
          },
          {
            id: "ah-2", role: "Volunteer", activity_date: "2026-03-01",
            hours_submitted: 3, hours_verified: 3, verification_status: "verified",
            organization_id: "org-1", opportunities: { name: "Tree Plantation", type: "environment" },
            organizations: { name: "Youth Republic" },
          },
        ],
      }) as never,
    );

    render(<PortfolioPage />);

    expect(await screen.findByText("Beach Cleanup")).toBeInTheDocument();
    expect(screen.getByText("Tree Plantation")).toBeInTheDocument();
    expect(screen.getAllByText("Environment")).toHaveLength(2);
    expect(screen.getByText("Volunteer Lead")).toBeInTheDocument();
  });

  it("[6] lists programmes/opportunities the volunteer has completed", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: { id: "vol-1", full_name: "Aisha Khan", city: "Lahore", institution: "LUMS", created_at: "2026-01-15T00:00:00Z" },
        totalVerifiedHours: 0,
        completedParticipations: [{ id: "p-1", opportunities: { name: "Winter Drive 2025" } }],
      }) as never,
    );

    render(<PortfolioPage />);

    expect(await screen.findByText("Winter Drive 2025")).toBeInTheDocument();
  });

  it("[6/over-build] when multiple organizations are present, activity is grouped/labelled by organization", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: { id: "vol-1", full_name: "Aisha Khan", city: "Lahore", institution: "LUMS", created_at: "2026-01-15T00:00:00Z" },
        totalVerifiedHours: 8,
        activityHours: [
          {
            id: "ah-1", role: "Volunteer", activity_date: "2026-02-01",
            hours_submitted: 5, hours_verified: 5, verification_status: "verified",
            organization_id: "org-1", opportunities: { name: "Beach Cleanup", type: "environment" },
            organizations: { name: "Youth Republic" },
          },
          {
            id: "ah-2", role: "Volunteer", activity_date: "2026-03-01",
            hours_submitted: 3, hours_verified: 3, verification_status: "verified",
            organization_id: "org-2", opportunities: { name: "Health Camp", type: "health" },
            organizations: { name: "Rizq" },
          },
        ],
      }) as never,
    );

    render(<PortfolioPage />);

    await waitFor(() => expect(screen.getByText("Beach Cleanup")).toBeInTheDocument());
    expect(screen.getByText(/Youth Republic/)).toBeInTheDocument();
    expect(screen.getByText(/Rizq/)).toBeInTheDocument();
  });

  it("shows the saved claim photo as a clickable square thumbnail that opens a lightbox", async () => {
    const user = userEvent.setup();
    vi.mocked(edgeFunctions.getVolunteerPortfolio).mockResolvedValue({
      programmes: [{ sessions: [{ id: "ah-1", photoAttachmentIds: ["ph-1"] }] }],
    } as never);
    vi.mocked(edgeFunctions.getAttachment).mockResolvedValue({ url: "https://signed.example/shift.jpg" });
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: { id: "vol-1", full_name: "Aisha Khan", city: "Lahore", institution: "LUMS", created_at: "2026-01-15T00:00:00Z" },
        totalVerifiedHours: 5,
        activityHours: [
          {
            id: "ah-1", role: "Volunteer", activity_date: "2026-02-01",
            hours_submitted: 5, hours_verified: null, verification_status: "pending",
            organization_id: "org-1", opportunities: { name: "Beach Cleanup", type: "environment" },
            organizations: { name: "Youth Republic" },
          },
        ],
      }) as never,
    );

    render(<PortfolioPage />);
    await user.click(await screen.findByRole("button", { name: /1 session/i }));

    const img = await screen.findByRole("img", { name: "Photo from this hours claim" });
    expect(img).toHaveAttribute("src", "https://signed.example/shift.jpg");
    expect(edgeFunctions.getAttachment).toHaveBeenCalledWith({ attachmentId: "ph-1" }, "t");

    await user.click(screen.getByRole("button", { name: "View photo from this hours claim" }));
    expect(screen.getByRole("dialog", { name: "Photo from this hours claim" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close photo preview" }));
    expect(screen.queryByRole("dialog", { name: "Photo from this hours claim" })).not.toBeInTheDocument();
  });

  it("renders Portfolio details tab with editable profile fields including gender, province, and country", async () => {
    const user = userEvent.setup();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: {
          id: "vol-1",
          full_name: "Aisha Khan",
          gender: "female",
          city: "Lahore",
          province: "Punjab",
          country: "Pakistan",
          institution: "LUMS",
          degree_program: "BSc Computer Science",
          phone: "0300-1111111",
          dob: "2001-04-12",
          created_at: "2026-01-15T00:00:00Z",
        },
        totalVerifiedHours: 10,
      }) as never,
    );

    render(<PortfolioPage />);
    await waitFor(() => expect(screen.getByText("Aisha Khan")).toBeInTheDocument());

    const detailsTab = screen.getByRole("button", { name: /details/i });
    await user.click(detailsTab);

    const phone = await screen.findByLabelText("Phone number");
    const dob = screen.getByLabelText("Date of birth");
    const contactRow = phone.closest(".portfolio-pair");
    expect(contactRow).toHaveClass("grid-2");
    expect(contactRow).toContainElement(dob);
    expect(screen.getByRole("combobox", { name: "Gender" })).toHaveTextContent("Female");
    expect(screen.getByLabelText("City")).toHaveValue("Lahore");
    expect(screen.getByLabelText("Province")).toHaveValue("Punjab");
    expect(screen.getByLabelText("Province")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Country")).toHaveValue("Pakistan");
    expect(screen.getByLabelText("Country")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Institution")).toBeInTheDocument();
    const degree = screen.getByLabelText("Degree program");
    expect(degree).toHaveValue("BSc Computer Science");
    expect(degree).not.toHaveAttribute("readonly");
    await user.clear(degree);
    await user.type(degree, "BS Economics");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(updateProfileField).toHaveBeenCalledWith(
        { fieldName: "degree_program", newValue: "BS Economics" },
        "t",
      );
    });
    expect(screen.getByLabelText("Emergency contact name")).toHaveValue("");
    expect(screen.getByLabelText("Emergency contact phone")).toHaveValue("");
    expect(screen.getByLabelText("Email address")).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Resend verification email" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Guardian name")).not.toBeInTheDocument();

    const identityRow = screen.getByLabelText("Identification type").closest(".identity-pair");
    expect(identityRow).toHaveClass("grid-2");
    expect(identityRow).toContainElement(screen.getByLabelText("CNIC number"));
    expect(screen.getByLabelText(/identity document/i)).toBeInTheDocument();
  });

  it("shows the editable guardian card with card-level actions under the card for minor volunteers", async () => {
    const user = userEvent.setup();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: {
          id: "vol-minor",
          full_name: "Ali Raza",
          email: "ali@example.com",
          phone: "0300-2222222",
          dob: "2014-05-10",
          gender: "male",
          city: "Lahore",
          province: "Punjab",
          country: "Pakistan",
          institution: "Beaconhouse",
          degree_program: "O-Levels",
          id_doc_type: "b_form",
          id_doc_number: "35202-1234567-1",
          guardian_name: "Raza Ahmed",
          guardian_contact: "0321-1234567",
          guardian_consent_at: "2026-01-15T00:00:00Z",
          created_at: "2026-01-15T00:00:00Z",
        },
        totalVerifiedHours: 0,
      }) as never,
    );

    render(<PortfolioPage />);
    await user.click(await screen.findByRole("button", { name: /details/i }));

    expect(await screen.findByText("Guardian Information & Consent")).toBeInTheDocument();
    const guardianName = screen.getByLabelText("Guardian name");
    expect(guardianName).toHaveValue("Raza Ahmed");
    expect(screen.getByLabelText("Guardian contact")).toHaveValue("0321-1234567");
    expect(screen.getByLabelText("Guardian consent")).toBeChecked();

    await user.clear(guardianName);
    await user.type(guardianName, "Ahmed Raza");

    const cardActions = document.querySelector(".field-actions.field-actions--card");
    const guardianCard = document.querySelector(".guardian-card");
    expect(cardActions).not.toBeNull();
    expect(guardianCard).not.toBeNull();
    expect(guardianCard!.contains(cardActions)).toBe(false);

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(updateSensitiveField).toHaveBeenCalledWith(
        {
          fieldName: "guardian",
          newValue: {
            guardianName: "Ahmed Raza",
            guardianContact: "0321-1234567",
            guardianConsent: true,
          },
        },
        "t",
      );
    });
  });

  it("hides the identity upload once the document is verified and tags the CNIC field", async () => {
    const user = userEvent.setup();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: {
          id: "vol-1",
          full_name: "Aisha Khan",
          email: "aisha@example.com",
          city: "Lahore",
          institution: "LUMS",
          created_at: "2026-01-15T00:00:00Z",
          status: "active",
          id_doc_type: "cnic",
          id_doc_number: "35202-1234567-1",
          dob: "1999-06-15",
        },
        totalVerifiedHours: 10,
      }) as never,
    );
    vi.mocked(getIdentityDocumentOnFile).mockResolvedValue({ onFile: true, filename: "cnic-scan.pdf" });

    render(<PortfolioPage />);
    await user.click(await screen.findByRole("button", { name: /details/i }));

    const cnic = await screen.findByLabelText("CNIC number");
    expect(cnic).toHaveValue("35202-1234567-1");
    expect(cnic).toHaveAttribute("readonly");
    const cnicField = cnic.closest(".field");
    expect(cnicField?.querySelector(".field-verified-label")).toHaveTextContent("Verified");
    expect(cnicField?.querySelector(".field-actions")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Discard changes" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/identity document/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/document on file/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/upload your cnic, b-form, or passport/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Identification type")).toHaveValue("CNIC (National Identity Card)");

    const dob = screen.getByLabelText("Date of birth");
    expect(dob).toHaveValue("15/06/1999");
    expect(dob).toHaveAttribute("readonly");
    const dobTag = dob.closest(".field")?.querySelector(".field-verified-label");
    expect(dobTag).toHaveTextContent("Date of birth");
    expect(dobTag?.querySelector(".pill")).toHaveTextContent("Verified");
    expect(screen.queryByText("Must match your official document.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Choose date from calendar" })).not.toBeInTheDocument();
  });

  it("keeps the identity upload card while the document is not verified", async () => {
    const user = userEvent.setup();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: {
          id: "vol-1",
          full_name: "Aisha Khan",
          email: "aisha@example.com",
          city: "Lahore",
          institution: "LUMS",
          created_at: "2026-01-15T00:00:00Z",
          status: "pending_verification",
          id_doc_type: "cnic",
          id_doc_number: "35202-1234567-1",
          dob: "2001-01-01",
        },
        totalVerifiedHours: 0,
      }) as never,
    );
    vi.mocked(getIdentityDocumentOnFile).mockResolvedValue({ onFile: true, filename: "cnic-scan.pdf" });

    render(<PortfolioPage />);
    await user.click(await screen.findByRole("button", { name: /details/i }));

    expect(await screen.findByLabelText(/identity document/i)).toBeInTheDocument();
    expect(await screen.findByText("Document on file: cnic-scan.pdf")).toBeInTheDocument();
    expect(screen.getByText(/upload your cnic, b-form, or passport/i)).toBeInTheDocument();
    const cnicInput = screen.getByLabelText("CNIC number");
    expect(cnicInput).not.toHaveAttribute("readonly");
    const cnicField = cnicInput.closest(".field");
    expect(cnicField?.querySelector(".field-verified-label")).toBeNull();
    expect(cnicField).toHaveTextContent("Must match your official document.");

    const dob = screen.getByLabelText("Date of birth");
    expect(dob).toHaveValue("01/01/2001");
    expect(dob).not.toHaveAttribute("readonly");
    const dobTag = dob.closest(".field")?.querySelector(".field-verified-label");
    expect(dobTag?.querySelector(".pill")).toHaveTextContent("Unverified");
    expect(dob.closest(".field")).toHaveTextContent("Must match your official document.");
    expect(screen.getByRole("button", { name: "Choose date from calendar" })).toBeInTheDocument();
    const fullNameField = screen.getByDisplayValue("Aisha Khan").closest(".field");
    expect(fullNameField?.querySelector(".pill")).toHaveTextContent("Unverified");
    expect(screen.getByText("Name is bound to your Volunteer ID and verified documents.")).toBeInTheDocument();
  });

  it("shows a verified email as read-only with no resend", async () => {
    const user = userEvent.setup();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: {
          id: "vol-1",
          full_name: "Aisha Khan",
          email: "aisha@example.com",
          city: "Lahore",
          institution: "LUMS",
          created_at: "2026-01-15T00:00:00Z",
        },
        totalVerifiedHours: 10,
      }, "2026-01-02T00:00:00Z") as never,
    );

    render(<PortfolioPage />);
    await user.click(await screen.findByRole("button", { name: /details/i }));

    const email = await screen.findByLabelText("Email address");
    expect(email).toHaveValue("aisha@example.com");
    expect(email).toHaveAttribute("readonly");
    expect(screen.getAllByText("Verified").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Resend verification email" })).not.toBeInTheDocument();
  });

  it("shows empty emergency contact fields on the details tab before the profile is saved", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: null,
        totalVerifiedHours: 0,
      }) as never,
    );

    render(<PortfolioPage />);

    await user.click(await screen.findByRole("button", { name: /details/i }));

    expect(screen.getByLabelText("Emergency contact name")).toHaveValue("");
    expect(screen.getByLabelText("Emergency contact phone")).toHaveValue("");
    expect(screen.getByLabelText("Full name")).toHaveValue("");
  });

  it("blocks logging hours for unverified volunteers and shows verification notice with support link", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: {
          id: "vol-1",
          full_name: "Aisha Khan",
          city: "Lahore",
          institution: "LUMS",
          created_at: "2026-01-15T00:00:00Z",
          status: "pending_verification",
        },
        totalVerifiedHours: 0,
        participations: [
          {
            id: "part-1",
            status: "in_progress",
            organization_id: "org-1",
            opportunities: { id: "opp-1", name: "Beach Cleanup" },
          },
        ],
      }) as never,
    );

    render(<PortfolioPage />);

    const logHoursBtn = await screen.findByRole("button", { name: "Log hours" });
    expect(logHoursBtn).toBeDisabled();
    expect(screen.getByText(/profile verification required to log hours/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "support" })).toHaveAttribute(
      "href",
      "mailto:support@themohsinproject.org",
    );
  });

  it("allows verified volunteers to log hours for a loggable programme", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        volunteer: {
          id: "vol-1",
          full_name: "Aisha Khan",
          city: "Lahore",
          institution: "LUMS",
          created_at: "2026-01-15T00:00:00Z",
          status: "active",
        },
        totalVerifiedHours: 0,
        participations: [
          {
            id: "part-1",
            status: "in_progress",
            organization_id: "org-1",
            opportunities: { id: "opp-1", name: "Beach Cleanup" },
          },
        ],
      }) as never,
    );

    render(<PortfolioPage />);

    const logHoursBtn = await screen.findByRole("button", { name: "Log hours" });
    expect(logHoursBtn).not.toBeDisabled();
    expect(screen.queryByText(/profile verification required to log hours/i)).not.toBeInTheDocument();
  });
});
