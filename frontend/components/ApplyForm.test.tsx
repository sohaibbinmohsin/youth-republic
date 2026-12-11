import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ApplyForm } from "./ApplyForm";
import * as edgeFunctions from "@/lib/edgeFunctions";
import { UNVERIFIED_APPLY_MESSAGE } from "@/lib/emailVerification";
import type { OpportunityDetailRow } from "@/lib/opportunityData";

const { mockMaybeSingle } = vi.hoisted(() => ({
  mockMaybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
}));

function createSelectChain() {
  const chain: {
    eq: ReturnType<typeof vi.fn>;
    order: ReturnType<typeof vi.fn>;
    limit: ReturnType<typeof vi.fn>;
    maybeSingle: typeof mockMaybeSingle;
  } = {
    eq: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    maybeSingle: mockMaybeSingle,
  };
  return chain;
}

vi.mock("@/lib/supabase/browserClient", () => ({
  getBrowserSupabaseClient: vi.fn(() => ({
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "u-1", email: "ayesha.k@example.com" } } }),
    },
    from: vi.fn(() => ({
      upsert: vi.fn().mockResolvedValue({ error: null }),
      select: vi.fn(() => createSelectChain()),
      insert: vi.fn().mockResolvedValue({ error: null }),
      update: vi.fn(() => ({
        eq: vi.fn().mockResolvedValue({ error: null }),
      })),
    })),
  })),
}));

vi.mock("@/lib/edgeFunctions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/edgeFunctions")>();
  return {
    ...actual,
    applyToOpportunity: vi.fn(),
    registerVolunteer: vi.fn().mockResolvedValue({ volunteerId: "v-new", volunteerCode: "YR-123" }),
    requestAttachmentUpload: vi.fn(),
    finalizeAttachment: vi.fn(),
  };
});

const opportunity = {
  id: "opp1",
  organization_id: "org1",
  application_form: {
    version: 1,
    fields: [
      { id: "why", type: "long_text", label: "Why do you want to volunteer?", required: true },
      { id: "shift", type: "radio", label: "Preferred shift", required: true, options: [
        { value: "am", label: "Morning" }, { value: "pm", label: "Evening" },
      ] },
      // 'consent' field is no longer stored in DB forms — the fixed confirmation checkbox in ApplyForm handles it.
    ],
  },
} as unknown as OpportunityDetailRow;

describe("ApplyForm (dynamic)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(edgeFunctions.applyToOpportunity).mockReset();
  });

  it("renders the identity fields and every field from the opportunity's application form", () => {
    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={opportunity}
        initialVolunteerProfile={{ fullName: "Ayesha Khan", email: "ayesha.k@example.com", phone: "0300 1234567" }}
      />,
    );

    expect(screen.getByLabelText("Full name")).toHaveValue("Ayesha Khan");
    expect(screen.queryByText("Must match your official document.")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("ayesha.k@example.com");
    expect(screen.getByLabelText(/Why do you want to volunteer\?/)).toBeInTheDocument();
    expect(screen.getByText("Preferred shift *")).toBeInTheDocument();
    expect(screen.getByLabelText("Morning")).toBeInTheDocument();
    // Fixed consent checkbox is always rendered by ApplyForm regardless of DB form fields
    expect(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria.")).toBeInTheDocument();
  });

  it("submits answers keyed by the form field ids and calls onSuccess", async () => {
    vi.mocked(edgeFunctions.applyToOpportunity).mockResolvedValue({ applicationId: "app1" });
    const onSuccess = vi.fn();
    const user = userEvent.setup();

    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={onSuccess}
        opportunity={opportunity}
        initialVolunteerProfile={{ emergencyContactName: "Fatima Khan", emergencyContactPhone: "0300-1111111" }}
      />,
    );

    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "I care about this cause.");
    await user.click(screen.getByLabelText("Evening"));
    await user.click(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria."));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    await waitFor(() => {
      expect(edgeFunctions.applyToOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          opportunityId: "opp1",
          answers: expect.objectContaining({ why: "I care about this cause.", shift: "pm" }),
        }),
        "session-token",
      );
      expect(onSuccess).toHaveBeenCalled();
    });
  });

  it("blocks submit when the email is unverified and still allows a draft", async () => {
    const user = userEvent.setup();
    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        emailVerified={false}
        onSuccess={vi.fn()}
        opportunity={opportunity}
        initialVolunteerProfile={{ emergencyContactName: "Fatima Khan", emergencyContactPhone: "0300-1111111" }}
      />,
    );

    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "I care about this cause.");
    await user.click(screen.getByLabelText("Evening"));
    await user.click(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria."));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(UNVERIFIED_APPLY_MESSAGE);
    expect(edgeFunctions.applyToOpportunity).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText(/Draft saved/i)).toBeInTheDocument();
    expect(edgeFunctions.applyToOpportunity).not.toHaveBeenCalled();
  });

  it("blocks submission and highlights the missing required fields (client-side)", async () => {
    const user = userEvent.setup();
    render(
      <ApplyForm opportunityId="opp1" accessToken="session-token" onSuccess={vi.fn()} opportunity={opportunity} />,
    );

    await user.click(screen.getByRole("button", { name: "Submit application" }));

    expect(await screen.findByText("Please fix the highlighted fields.")).toBeInTheDocument();
    expect(edgeFunctions.applyToOpportunity).not.toHaveBeenCalled();
  });

  it("surfaces a server error message when the submission fails", async () => {
    vi.mocked(edgeFunctions.applyToOpportunity).mockRejectedValue(new Error("opportunity_unavailable"));
    const user = userEvent.setup();
    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={opportunity}
        initialVolunteerProfile={{ emergencyContactName: "Fatima Khan", emergencyContactPhone: "0300-1111111" }}
      />,
    );

    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "I want to help.");
    await user.click(screen.getByLabelText("Morning"));
    await user.click(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria."));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    expect(await screen.findByText("This opportunity is no longer accepting applications.")).toBeInTheDocument();
  });

  it("renders a select dropdown question with custom card and updates selected answer", async () => {
    const user = userEvent.setup();
    const oppWithSelect = {
      id: "opp2",
      organization_id: "org1",
      application_form: {
        version: 1,
        fields: [
          {
            id: "availability",
            type: "select",
            label: "When are you available?",
            required: true,
            options: [
              { value: "mornings", label: "Weekday mornings" },
              { value: "evenings", label: "Weekday evenings" },
            ],
          },
        ],
      },
    } as unknown as OpportunityDetailRow;

    render(
      <ApplyForm
        opportunityId="opp2"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={oppWithSelect}
      />,
    );

    expect(screen.getByText("When are you available? *")).toBeInTheDocument();
    const trigger = screen.getByRole("combobox", { name: "When are you available?" });
    await user.click(trigger);

    const listbox = screen.getByRole("listbox");
    expect(listbox).toBeInTheDocument();
    await user.click(within(listbox).getByText("Weekday evenings"));

    expect(trigger).toHaveTextContent("Weekday evenings");
  });

  it("renders pending profile details section when hasPendingDetails is true", () => {
    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={opportunity}
        initialVolunteerProfile={{
          fullName: "Bilal Ahmed",
          email: "bilal@example.com",
          hasPendingDetails: true,
        }}
      />,
    );

    expect(screen.getByText("Your Profile Details")).toBeInTheDocument();
    expect(screen.getByText("Pending Details")).toBeInTheDocument();
    expect(screen.getByLabelText("Date of birth *")).toBeInTheDocument();
    expect(screen.getByLabelText("Gender *")).toBeInTheDocument();
    expect(screen.getByLabelText("City *")).toBeInTheDocument();
    expect(screen.getByLabelText("Province *")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Country *")).toHaveValue("Pakistan");
    expect(screen.getByLabelText("Country *")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Institution *")).toBeInTheDocument();
    expect(screen.getByLabelText("Degree program *")).toBeInTheDocument();
    expect(screen.getByLabelText(/CNIC number/i)).toBeInTheDocument();
    expect(screen.getAllByText("Must match your official document.")).toHaveLength(3);

    const card = screen.getByRole("heading", { name: "Your Profile Details" }).closest(".rounded-xl");
    const emergencyName = screen.getByLabelText("Emergency contact name *");
    const emergencyPhone = screen.getByLabelText("Emergency contact phone *");
    expect(card).toContainElement(emergencyName);
    expect(card).toContainElement(emergencyPhone);
    const degree = screen.getByLabelText("Degree program *");
    expect(degree.compareDocumentPosition(emergencyName) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const documentType = screen.getByLabelText("Document type *");
    expect(emergencyName.compareDocumentPosition(documentType) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("An emergency contact is required before you can submit.")).not.toBeInTheDocument();
    expect(screen.queryByText(/next of kin/i)).not.toBeInTheDocument();
  });

  it("keeps emergency contact inside the profile card and above guardian information", async () => {
    const user = userEvent.setup();
    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={opportunity}
        initialVolunteerProfile={{
          fullName: "Bilal Ahmed",
          email: "bilal@example.com",
          hasPendingDetails: true,
        }}
      />,
    );

    await user.type(screen.getByLabelText("Date of birth *"), "2015-01-01");

    const card = screen.getByRole("heading", { name: "Your Profile Details" }).closest(".rounded-xl");
    const emergencyName = screen.getByLabelText("Emergency contact name *");
    const guardian = screen.getByRole("heading", { name: /Guardian Information/ });
    const guardianCard = guardian.closest(".guardian-card");

    expect(card).toContainElement(emergencyName);
    expect(guardianCard).not.toContainElement(emergencyName);
    expect(emergencyName.compareDocumentPosition(guardian) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("An emergency contact is required before you can submit.")).not.toBeInTheDocument();
  });

  it("saves draft to cloud and shows confirmation notice when clicking Save draft", async () => {
    const user = userEvent.setup();
    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={opportunity}
        initialVolunteerProfile={{
          fullName: "Ayesha Khan",
          email: "ayesha.k@example.com",
          phone: "0300 1234567",
        }}
      />,
    );

    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "Draft answers here.");
    const saveBtn = screen.getByRole("button", { name: "Save draft" });
    await user.click(saveBtn);

    expect(await screen.findByText(/Draft saved/i)).toBeInTheDocument();
    expect(edgeFunctions.applyToOpportunity).not.toHaveBeenCalled();
  });

  it("blocks submit when the emergency contact is missing", async () => {
    const user = userEvent.setup();
    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={opportunity}
        initialVolunteerProfile={{ fullName: "Ayesha Khan", email: "ayesha.k@example.com", phone: "0300 1234567" }}
      />,
    );

    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "I care about this cause.");
    await user.click(screen.getByLabelText("Evening"));
    await user.click(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria."));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    expect(await screen.findByText("Emergency contact name is required")).toBeInTheDocument();
    expect(screen.getByText("Emergency contact phone is required")).toBeInTheDocument();
    expect(edgeFunctions.applyToOpportunity).not.toHaveBeenCalled();
  });

  it("allows B-Form, CNIC, and Passport for minors and shows inline guardian errors when missing", async () => {
    const user = userEvent.setup();
    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={opportunity}
        initialVolunteerProfile={{
          fullName: "Bilal Ahmed",
          email: "bilal@example.com",
          hasPendingDetails: true,
        }}
      />,
    );

    await user.type(screen.getByLabelText("Date of birth *"), "2015-01-01");

    const docTypeSelect = screen.getByRole("combobox", { name: /Document type/i });
    await user.click(docTypeSelect);
    expect(screen.getByRole("option", { name: /B-Form/i })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /CNIC \(National Identity Card\)/i })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Passport/i })).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: /CNIC \(National Identity Card\)/i }));

    await user.click(screen.getByRole("button", { name: "Submit application" }));
    expect(await screen.findByText("Guardian name is required")).toBeInTheDocument();
    expect(screen.getByText("Guardian contact is required")).toBeInTheDocument();
    expect(screen.getByText("Guardian consent is required for volunteers under 18")).toBeInTheDocument();
    expect(screen.queryByText(/must provide a B-Form/i)).not.toBeInTheDocument();
    expect(edgeFunctions.registerVolunteer).not.toHaveBeenCalled();
  });

  it("requires either document upload or physical verification checkmark, and submits with physicalVerification when checked", async () => {
    vi.mocked(edgeFunctions.registerVolunteer).mockResolvedValue({
      volunteerId: "vol-new",
      volunteerCode: "YR-2026-000100",
    });
    vi.mocked(edgeFunctions.applyToOpportunity).mockResolvedValue({
      applicationId: "app-new",
    });
    const onSuccess = vi.fn();
    const user = userEvent.setup();
    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={onSuccess}
        opportunity={opportunity}
        initialVolunteerProfile={{
          fullName: "Bilal Ahmed",
          email: "bilal@example.com",
          phone: "0300 1234567",
          dob: "2000-01-01",
          gender: "male",
          country: "Pakistan",
          province: "Punjab",
          city: "Lahore",
          institution: "LUMS",
          degreeProgram: "BS CS",
          idDocType: "cnic",
          idDocNumber: "35202-1234567-1",
          emergencyContactName: "Sara Khan",
          emergencyContactPhone: "0300 7654321",
          hasPendingDetails: true,
        }}
      />,
    );

    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "I want to help.");
    await user.click(screen.getByLabelText("Evening"));
    await user.click(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria."));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    expect(
      await screen.findByText("Please upload your CNIC document scan, or select in-person verification"),
    ).toBeInTheDocument();
    expect(edgeFunctions.registerVolunteer).not.toHaveBeenCalled();

    await user.click(screen.getByRole("checkbox", { name: /verify my identity in person instead/i }));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    await waitFor(() =>
      expect(edgeFunctions.registerVolunteer).toHaveBeenCalledWith(
        expect.objectContaining({
          physicalVerification: true,
        }),
        "session-token",
      ),
    );
    expect(edgeFunctions.applyToOpportunity).toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalled();
  });

  it("shows exact already-applied error message when re-applying", async () => {
    vi.mocked(edgeFunctions.applyToOpportunity).mockRejectedValue(new Error("already_rejected"));
    const user = userEvent.setup();
    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={opportunity}
        initialVolunteerProfile={{
          id: "vol-1",
          fullName: "Ayesha Khan",
          email: "ayesha@example.com",
          phone: "0300 1234567",
          emergencyContactName: "Sara Khan",
          emergencyContactPhone: "0300 7654321",
        }}
      />,
    );

    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "Trying again.");
    await user.click(screen.getByLabelText("Evening"));
    await user.click(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria."));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    expect(
      await screen.findByText(
        "Your previous application for this opportunity was not selected. Each volunteer can only apply once.",
      ),
    ).toBeInTheDocument();
  });
});

describe("ApplyForm (chapter affiliation)", () => {
  const orgChapters = [
    { id: "ch-lhr", name: "Lahore Chapter" },
    { id: "ch-isb", name: "Islamabad Chapter" },
  ];

  const baseProfile = {
    id: "vol-1",
    fullName: "Ayesha Khan",
    email: "ayesha.k@example.com",
    phone: "0300 1234567",
    emergencyContactName: "Fatima Khan",
    emergencyContactPhone: "0300-1111111",
  };

  const oppWithoutChapters = {
    id: "opp1",
    organization_id: "org1",
    organizations: { id: "org1", name: "Rizq" },
    application_form: {
      version: 1,
      fields: [{ id: "why", type: "long_text", label: "Why do you want to volunteer?", required: true }],
    },
  } as unknown as OpportunityDetailRow;

  const oppWithChapters = {
    ...oppWithoutChapters,
    org_chapters: orgChapters,
  } as unknown as OpportunityDetailRow;

  beforeEach(() => {
    localStorage.clear();
    vi.mocked(edgeFunctions.applyToOpportunity).mockReset();
    mockMaybeSingle.mockReset().mockResolvedValue({ data: null, error: null });
  });

  it("does not render chapter affiliation question when org_chapters is empty/undefined and submits without it", async () => {
    vi.mocked(edgeFunctions.applyToOpportunity).mockResolvedValue({ applicationId: "app1" });
    const onSuccess = vi.fn();
    const user = userEvent.setup();

    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={onSuccess}
        opportunity={oppWithoutChapters}
        initialVolunteerProfile={baseProfile}
      />,
    );

    expect(screen.queryByText(/Are you currently associated with a/i)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "I want to help.");
    await user.click(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria."));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    await waitFor(() => {
      expect(edgeFunctions.applyToOpportunity).toHaveBeenCalledTimes(1);
    });
    const [payload] = vi.mocked(edgeFunctions.applyToOpportunity).mock.calls[0];
    expect(payload.chapterAffiliation).toBeUndefined();
    expect(onSuccess).toHaveBeenCalled();
  });

  it("renders org-branded chapter affiliation question when org_chapters has chapters and validates on submit", async () => {
    const user = userEvent.setup();

    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={oppWithChapters}
        initialVolunteerProfile={baseProfile}
      />,
    );

    expect(screen.getByText(/Are you currently associated with a Rizq Chapter\?/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Yes")).toBeInTheDocument();
    expect(screen.getByLabelText("No")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "I want to help.");
    await user.click(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria."));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    expect(await screen.findByText("Please fix the highlighted fields.")).toBeInTheDocument();
    expect(edgeFunctions.applyToOpportunity).not.toHaveBeenCalled();
  });

  it("reveals CustomSelect with org_chapters + Other when Yes is selected and submits selected chapterId", async () => {
    vi.mocked(edgeFunctions.applyToOpportunity).mockResolvedValue({ applicationId: "app1" });
    const onSuccess = vi.fn();
    const user = userEvent.setup();

    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={onSuccess}
        opportunity={oppWithChapters}
        initialVolunteerProfile={baseProfile}
      />,
    );

    await user.click(screen.getByLabelText("Yes"));

    const trigger = screen.getByRole("combobox", { name: /Which chapter\?/i });
    await user.click(trigger);

    const listbox = screen.getByRole("listbox");
    expect(within(listbox).getByText("Lahore Chapter")).toBeInTheDocument();
    expect(within(listbox).getByText("Islamabad Chapter")).toBeInTheDocument();
    expect(within(listbox).getByText("Other")).toBeInTheDocument();

    await user.click(within(listbox).getByText("Islamabad Chapter"));

    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "I want to help.");
    await user.click(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria."));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    await waitFor(() => {
      expect(edgeFunctions.applyToOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          opportunityId: "opp1",
          chapterAffiliation: { affiliated: true, chapterId: "ch-isb" },
        }),
        "session-token",
      );
      expect(onSuccess).toHaveBeenCalled();
    });
  });

  it("reveals text input when Other is selected, validates blank, and submits otherChapterName", async () => {
    vi.mocked(edgeFunctions.applyToOpportunity).mockResolvedValue({ applicationId: "app1" });
    const onSuccess = vi.fn();
    const user = userEvent.setup();

    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={onSuccess}
        opportunity={oppWithChapters}
        initialVolunteerProfile={baseProfile}
      />,
    );

    await user.click(screen.getByLabelText("Yes"));
    await user.click(screen.getByRole("combobox", { name: /Which chapter\?/i }));
    await user.click(within(screen.getByRole("listbox")).getByText("Other"));

    const otherInput = screen.getByLabelText(/Chapter name/i);
    expect(otherInput).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "I want to help.");
    await user.click(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria."));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    expect(await screen.findByText("Please fix the highlighted fields.")).toBeInTheDocument();
    expect(edgeFunctions.applyToOpportunity).not.toHaveBeenCalled();

    await user.type(otherInput, "Karachi Chapter");
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    await waitFor(() => {
      expect(edgeFunctions.applyToOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          opportunityId: "opp1",
          chapterAffiliation: { affiliated: true, chapterId: null, otherChapterName: "Karachi Chapter" },
        }),
        "session-token",
      );
      expect(onSuccess).toHaveBeenCalled();
    });
  });

  it("sends affiliated: false when No is selected", async () => {
    vi.mocked(edgeFunctions.applyToOpportunity).mockResolvedValue({ applicationId: "app1" });
    const onSuccess = vi.fn();
    const user = userEvent.setup();

    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={onSuccess}
        opportunity={oppWithChapters}
        initialVolunteerProfile={baseProfile}
      />,
    );

    await user.click(screen.getByLabelText("No"));
    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "I want to help.");
    await user.click(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria."));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    await waitFor(() => {
      expect(edgeFunctions.applyToOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          opportunityId: "opp1",
          chapterAffiliation: { affiliated: false },
        }),
        "session-token",
      );
      expect(onSuccess).toHaveBeenCalled();
    });
  });

  it("pre-fills Yes and chapter from initialChapterId when it matches an active chapter in org_chapters", async () => {
    vi.mocked(edgeFunctions.applyToOpportunity).mockResolvedValue({ applicationId: "app1" });
    const onSuccess = vi.fn();
    const user = userEvent.setup();

    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={onSuccess}
        opportunity={oppWithChapters}
        initialVolunteerProfile={baseProfile}
        initialChapterId="ch-lhr"
      />,
    );

    expect(screen.getByLabelText("Yes")).toBeChecked();
    expect(screen.getByRole("combobox", { name: /Which chapter\?/i })).toHaveTextContent("Lahore Chapter");

    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "I want to help.");
    await user.click(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria."));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    await waitFor(() => {
      expect(edgeFunctions.applyToOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          opportunityId: "opp1",
          chapterAffiliation: { affiliated: true, chapterId: "ch-lhr" },
        }),
        "session-token",
      );
      expect(onSuccess).toHaveBeenCalled();
    });
  });

  it("pre-fills Yes and chapter from volunteer_chapter_link when initialChapterId is omitted", async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { chapter_id: "ch-isb" }, error: null });

    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={oppWithChapters}
        initialVolunteerProfile={baseProfile}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Yes")).toBeChecked();
      expect(screen.getByRole("combobox", { name: /Which chapter\?/i })).toHaveTextContent("Islamabad Chapter");
    });
  });

  it("ignores inactive/missing initialChapterId or linkedChapterId that is not in org_chapters", async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { chapter_id: "ch-inactive" }, error: null });

    const { rerender } = render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={oppWithChapters}
        initialVolunteerProfile={baseProfile}
      />,
    );

    await waitFor(() => {
      expect(mockMaybeSingle).toHaveBeenCalled();
    });
    expect(screen.getByLabelText("Yes")).not.toBeChecked();
    expect(screen.getByLabelText("No")).not.toBeChecked();
    expect(screen.queryByRole("combobox", { name: /Which chapter\?/i })).not.toBeInTheDocument();

    rerender(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={oppWithChapters}
        initialVolunteerProfile={baseProfile}
        initialChapterId="ch-nonexistent"
      />,
    );

    expect(screen.getByLabelText("Yes")).not.toBeChecked();
    expect(screen.getByLabelText("No")).not.toBeChecked();
    expect(screen.queryByRole("combobox", { name: /Which chapter\?/i })).not.toBeInTheDocument();
  });

  it("renders server 422 invalid_chapter fieldErrors.chapterAffiliation and clears it on selection change", async () => {
    vi.mocked(edgeFunctions.applyToOpportunity).mockRejectedValueOnce(
      new edgeFunctions.ValidationError(
        { chapterAffiliation: "Please select a valid chapter affiliation." },
        "invalid_chapter",
      ),
    );
    const user = userEvent.setup();

    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={oppWithChapters}
        initialVolunteerProfile={baseProfile}
      />,
    );

    await user.click(screen.getByLabelText("Yes"));
    await user.click(screen.getByRole("combobox", { name: /Which chapter\?/i }));
    await user.click(within(screen.getByRole("listbox")).getByText("Lahore Chapter"));
    await user.type(screen.getByLabelText(/Why do you want to volunteer\?/), "I want to help.");
    await user.click(screen.getByLabelText("I confirm my details are accurate and I meet the eligibility criteria."));
    await user.click(screen.getByRole("button", { name: "Submit application" }));

    expect(await screen.findByText("Please select a valid chapter affiliation.")).toBeInTheDocument();

    await user.click(screen.getByLabelText("No"));
    expect(screen.queryByText("Please select a valid chapter affiliation.")).not.toBeInTheDocument();
  });

  it("uses 'an organization Chapter' phrasing when organizations.name is absent", () => {
    const oppUnnamedOrg = {
      id: "opp1",
      organization_id: "org1",
      org_chapters: orgChapters,
      application_form: {
        version: 1,
        fields: [{ id: "why", type: "long_text", label: "Why do you want to volunteer?", required: true }],
      },
    } as unknown as OpportunityDetailRow;

    render(
      <ApplyForm
        opportunityId="opp1"
        accessToken="session-token"
        onSuccess={vi.fn()}
        opportunity={oppUnnamedOrg}
        initialVolunteerProfile={baseProfile}
      />,
    );

    expect(
      screen.getByText(/Are you currently associated with an organization Chapter\?/i),
    ).toBeInTheDocument();
  });
});

