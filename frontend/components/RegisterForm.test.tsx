import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { RegisterForm } from "./RegisterForm";
import * as edgeFunctions from "@/lib/edgeFunctions";

vi.mock("@/lib/edgeFunctions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/edgeFunctions")>();
  return {
    ...actual,
    registerVolunteer: vi.fn(),
  };
});

async function fillBaseFields(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Full name"), "Test Volunteer");
  await user.type(screen.getByLabelText("Phone"), "0300-1111111");
  await user.type(screen.getByLabelText("City"), "Lahore");
  await user.type(screen.getByLabelText("Institution"), "LUMS");
  await user.click(await screen.findByRole("option", { name: /Lahore University of Management Sciences/i }));
  await user.type(screen.getByLabelText("Degree program"), "BSCS");
  await user.selectOptions(screen.getByLabelText("Gender"), "female");
  await user.type(screen.getByLabelText("Emergency contact name"), "Sara Khan");
  await user.type(screen.getByLabelText("Emergency contact phone"), "03007654321");
}

describe("RegisterForm", () => {
  const accessToken = "session-token";

  beforeEach(() => {
    vi.mocked(edgeFunctions.registerVolunteer).mockReset();
  });

  it("tells the volunteer that name, date of birth, and CNIC must match their document", () => {
    render(<RegisterForm accessToken={accessToken} email="test@example.com" showCnicUpload />);
    const notes = screen.getAllByText("Must match your official document.");
    expect(notes).toHaveLength(3);
    expect(screen.getByLabelText("Full name").closest(".field")).toContainElement(notes[0]);
    expect(screen.getByLabelText("Date of birth").closest(".field")).toContainElement(notes[1]);
    expect(screen.getByLabelText("CNIC number").closest(".field")).toContainElement(notes[2]);
    expect(screen.getByLabelText("Email").closest(".field")).not.toHaveTextContent("Must match your official document.");
  });

  it("does not show guardian fields for an adult DOB", async () => {
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" />);
    await user.type(screen.getByLabelText("Date of birth"), "1999-01-01");
    expect(screen.queryByLabelText("Guardian name")).not.toBeInTheDocument();
  });

  it("shows guardian fields for a minor DOB", async () => {
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" />);
    await user.type(screen.getByLabelText("Date of birth"), "2015-01-01");
    expect(screen.getByLabelText("Guardian name")).toBeInTheDocument();
  });

  it("submits the form and calls registerVolunteer with the access token", async () => {
    vi.mocked(edgeFunctions.registerVolunteer).mockResolvedValue({ volunteerId: "v1", volunteerCode: "VOL-2026-000001" });
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" />);

    await fillBaseFields(user);
    await user.type(screen.getByLabelText("Date of birth"), "1999-01-01");
    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    await waitFor(() => {
      expect(edgeFunctions.registerVolunteer).toHaveBeenCalledWith(
        expect.objectContaining({
          fullName: "Test Volunteer",
          email: "test@example.com",
          dob: "1999-01-01",
          emergencyContact: { name: "Sara Khan", phone: "0300 7654321" },
        }),
        accessToken,
      );
    });
  });

  it("calls onSkip callback when Skip for now button is clicked", async () => {
    const onSkip = vi.fn();
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" onSkip={onSkip} />);

    const skipBtn = screen.getByRole("button", { name: /skip for now/i });
    expect(skipBtn).toBeInTheDocument();
    await user.click(skipBtn);
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("pre-fills Email from the authenticated account and does not let it be edited", async () => {
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="signedup@example.com" />);

    const emailField = screen.getByLabelText("Email");
    expect(emailField).toHaveValue("signedup@example.com");
    expect(emailField).toHaveAttribute("readonly");

    await user.type(emailField, "someone-else@example.com");
    expect(emailField).toHaveValue("signedup@example.com");
  });

  it("blocks submit for a minor when guardian name, contact, or consent is missing", async () => {
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" />);

    await fillBaseFields(user);
    await user.type(screen.getByLabelText("Date of birth"), "2015-01-01");
    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    expect(edgeFunctions.registerVolunteer).not.toHaveBeenCalled();
    expect(screen.getByText("Guardian name is required")).toBeInTheDocument();
    expect(screen.getByText("Guardian contact is required")).toBeInTheDocument();
    expect(screen.getByText("Guardian consent is required for volunteers under 18")).toBeInTheDocument();
    expect(screen.getByLabelText("Guardian name")).toBeRequired();
    expect(screen.getByLabelText("Guardian contact")).toBeRequired();
    expect(screen.getByLabelText("Guardian consent")).toBeRequired();
  });

  it("shows the server error message when registration fails", async () => {
    vi.mocked(edgeFunctions.registerVolunteer).mockRejectedValue(new Error("minor_consent_required"));
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" />);

    await fillBaseFields(user);
    await user.type(screen.getByLabelText("Date of birth"), "2015-01-01");
    await user.type(screen.getByLabelText("Guardian name"), "Parent Name");
    await user.type(screen.getByLabelText("Guardian contact"), "0300-9999999");
    await user.click(screen.getByLabelText("Guardian consent"));
    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    expect(await screen.findByText("Please fix the highlighted fields.")).toBeInTheDocument();
  });

  it("shows empty emergency contact fields before the form has been saved", () => {
    render(<RegisterForm accessToken={accessToken} email="test@example.com" />);

    expect(screen.getByLabelText("Emergency contact name")).toHaveValue("");
    expect(screen.getByLabelText("Emergency contact phone")).toHaveValue("");
    expect(screen.getByLabelText("Emergency contact name")).toBeRequired();
    expect(screen.getByLabelText("Emergency contact phone")).toBeRequired();
    expect(screen.getByLabelText("Full name")).toBeRequired();
    expect(screen.queryByText(/next of kin/i)).not.toBeInTheDocument();
    expect(screen.queryByText("An emergency contact is required before you can submit.")).not.toBeInTheDocument();
  });

  it("sends the emergency contact with the profile when it is filled in", async () => {
    vi.mocked(edgeFunctions.registerVolunteer).mockResolvedValue({ volunteerId: "v1", volunteerCode: "YR-2026-000001" });
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" />);

    await fillBaseFields(user);
    await user.type(screen.getByLabelText("Date of birth"), "1999-01-01");
    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    await waitFor(() => {
      expect(edgeFunctions.registerVolunteer).toHaveBeenCalledWith(
        expect.objectContaining({
          emergencyContact: { name: "Sara Khan", phone: "0300 7654321" },
        }),
        accessToken,
      );
    });
  });

  it("keeps the editable fields after save and does not show the Volunteer ID card", async () => {
    vi.mocked(edgeFunctions.registerVolunteer).mockResolvedValue({ volunteerId: "v1", volunteerCode: "YR-2026-000001" });
    const onSuccess = vi.fn();
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" onSuccess={onSuccess} />);

    await fillBaseFields(user);
    await user.type(screen.getByLabelText("Date of birth"), "1999-01-01");
    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText("YR-2026-000001")).not.toBeInTheDocument();
    expect(screen.queryByText(/your Volunteer ID/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Full name")).toHaveValue("Test Volunteer");
    expect(screen.getByLabelText("Emergency contact name")).toHaveValue("Sara Khan");
  });

  it("blocks submit and shows which fields are missing when mandatory fields are left blank", async () => {
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" />);

    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    expect(edgeFunctions.registerVolunteer).not.toHaveBeenCalled();
    expect(screen.getByText(/please fill in.*full name/i)).toBeInTheDocument();
    expect(screen.getByText("Full name is required")).toBeInTheDocument();
    expect(screen.getByText("Emergency contact name is required")).toBeInTheDocument();
    expect(screen.getByText("Emergency contact phone is required")).toBeInTheDocument();
    expect(screen.getByText("City is required")).toBeInTheDocument();
    expect(screen.getByText("Date of birth is required")).toBeInTheDocument();
  });

  it("shows a required error when a prefilled name is cleared", async () => {
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" initialFullName="Ayesha Khan" />);

    await user.clear(screen.getByLabelText("Full name"));
    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    expect(edgeFunctions.registerVolunteer).not.toHaveBeenCalled();
    expect(screen.getByText("Full name is required")).toBeInTheDocument();
    expect(screen.getByLabelText("Full name").closest(".field")).toHaveClass("has-error");
  });

  it("formats 0-prefixed and +-prefixed phone numbers automatically as the user types", async () => {
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" />);

    const phoneInput = screen.getByLabelText("Phone");
    await user.type(phoneInput, "03001234567");
    expect(phoneInput).toHaveValue("0300 1234567");

    await user.clear(phoneInput);
    await user.type(phoneInput, "+923001234567");
    expect(phoneInput).toHaveValue("+92 300 1234567");
  });

  it("scrolls to the top-most error field when submit fails validation", async () => {
    const scrollMock = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollMock;
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" />);

    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    await waitFor(() => {
      expect(scrollMock).toHaveBeenCalled();
    });
  });

  it("updates labels, placeholders, and payload when Passport is selected", async () => {
    vi.mocked(edgeFunctions.registerVolunteer).mockResolvedValue({ volunteerId: "v2", volunteerCode: "YR-2026-000002" });
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" showCnicUpload={true} />);

    expect(screen.getByText("Identity Details & Document")).toBeInTheDocument();
    expect(screen.getByLabelText("CNIC number")).toBeInTheDocument();

    const docTypeSelect = screen.getByRole("combobox", { name: /Document type/i });
    await user.click(docTypeSelect);
    await user.click(screen.getByRole("option", { name: /Passport/i }));

    const passportInput = screen.getByLabelText("Passport number");
    expect(passportInput).toBeInTheDocument();
    expect(passportInput).toHaveAttribute("placeholder", "e.g. AB1234567");
    expect(screen.getByLabelText("Passport document")).toBeInTheDocument();

    await user.type(passportInput, "ab1234567");
    expect(passportInput).toHaveValue("AB1234567");

    await fillBaseFields(user);
    await user.type(screen.getByLabelText("Date of birth"), "1995-05-15");
    await user.click(screen.getByRole("checkbox", { name: /verify my identity in person instead/i }));
    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    await waitFor(() => {
      expect(edgeFunctions.registerVolunteer).toHaveBeenCalledWith(
        expect.objectContaining({
          idDocType: "passport",
          idDocNumber: "AB1234567",
          physicalVerification: true,
        }),
        accessToken,
      );
    });
  });

  it("allows B-Form, CNIC, and Passport for minors and lets them select CNIC or Passport", async () => {
    vi.mocked(edgeFunctions.registerVolunteer).mockResolvedValue({ volunteerId: "v3", volunteerCode: "YR-2026-000003" });
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" showCnicUpload={true} />);

    await user.type(screen.getByLabelText("Date of birth"), "2015-01-01");

    expect(screen.getByText("Identity Details & Document")).toBeInTheDocument();
    expect(screen.getByLabelText("B-Form number")).toBeInTheDocument();
    const docTypeSelect = screen.getByRole("combobox", { name: /Document type/i });
    await user.click(docTypeSelect); // open popup
    expect(screen.getByRole("option", { name: /B-Form/i })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /CNIC \(National Identity Card\)/i })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Passport/i })).toBeInTheDocument();

    // Select Passport for a minor — should not reset back to B-Form
    await user.click(screen.getByRole("option", { name: /Passport/i }));
    const passportInput = screen.getByLabelText("Passport number");
    expect(passportInput).toBeInTheDocument();
    await user.type(passportInput, "AB9876543");

    await fillBaseFields(user);
    await user.type(screen.getByLabelText("Guardian name"), "Parent Name");
    await user.type(screen.getByLabelText("Guardian contact"), "0300-9999999");
    await user.click(screen.getByLabelText("Guardian consent"));
    await user.click(screen.getByRole("checkbox", { name: /verify my identity in person instead/i }));
    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    await waitFor(() => {
      expect(edgeFunctions.registerVolunteer).toHaveBeenCalledWith(
        expect.objectContaining({
          idDocType: "passport",
          idDocNumber: "AB9876543",
          physicalVerification: true,
          guardianName: "Parent Name",
          guardianContact: "0300-9999999",
          guardianConsent: true,
        }),
        accessToken,
      );
    });
  });

  it("restricts document type for adults to CNIC and Passport only (no B-Form)", async () => {
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" showCnicUpload={true} />);

    // Default DOB is adult or empty -> not minor
    const docTypeSelect = screen.getByRole("combobox", { name: /Document type/i });
    await user.click(docTypeSelect); // open popup
    expect(screen.getByRole("option", { name: /CNIC \(National Identity Card\)/i })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Passport/i })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /B-Form/i })).not.toBeInTheDocument();
    await user.click(document.body); // close popup
  });

  it("displays field error when id_doc_already_registered is returned by server", async () => {
    vi.mocked(edgeFunctions.registerVolunteer).mockRejectedValue(new Error("id_doc_already_registered"));
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" showCnicUpload={true} />);

    await fillBaseFields(user);
    await user.type(screen.getByLabelText("Date of birth"), "1999-01-01");
    await user.type(screen.getByLabelText("CNIC number"), "35202-1234567-1");
    await user.click(screen.getByRole("checkbox", { name: /verify my identity in person instead/i }));
    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    expect(await screen.findByText("This identification number is already registered with another account.")).toBeInTheDocument();
  });

  it("maps HTTP 422 ValidationError with empty fieldErrors to the matching field error", async () => {
    vi.mocked(edgeFunctions.registerVolunteer).mockRejectedValue(
      new edgeFunctions.ValidationError({}, "phone_already_registered"),
    );
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" showCnicUpload={true} />);

    await fillBaseFields(user);
    await user.type(screen.getByLabelText("Date of birth"), "1999-01-01");
    await user.type(screen.getByLabelText("CNIC number"), "35202-1234567-1");
    await user.click(screen.getByRole("checkbox", { name: /verify my identity in person instead/i }));
    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    expect(await screen.findByText("This phone number is already registered with another account.")).toBeInTheDocument();
    expect(screen.queryByText("phone_already_registered")).not.toBeInTheDocument();
  });

  it("validates and highlights CNIC number and document/physical requirement when showCnicUpload is true", async () => {
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" showCnicUpload={true} />);

    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    expect(edgeFunctions.registerVolunteer).not.toHaveBeenCalled();
    const cnicInput = screen.getByLabelText("CNIC number");
    expect(cnicInput).toHaveClass("input-error");
    expect(screen.getByText("CNIC number is required")).toBeInTheDocument();
    expect(
      screen.getByText("Please upload your CNIC document scan, or select in-person verification"),
    ).toBeInTheDocument();
  });

  it("auto-fills readonly Province from selected City, locks Country to Pakistan, and blocks non-list cities", async () => {
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" />);

    const countryInput = screen.getByLabelText("Country");
    expect(countryInput).toHaveValue("Pakistan");
    expect(countryInput).toHaveAttribute("readonly");

    const provinceInput = screen.getByLabelText("Province");
    expect(provinceInput).toHaveAttribute("readonly");
    expect(provinceInput).toHaveValue("");

    const cityInput = screen.getByLabelText("City");
    await user.type(cityInput, "Kar");
    await user.click(await screen.findByRole("option", { name: /Karachi/i }));
    expect(cityInput).toHaveValue("Karachi");
    expect(provinceInput).toHaveValue("Sindh");

    // Replacing with an arbitrary city clears province and blocks submit
    await user.clear(cityInput);
    await user.type(cityInput, "Custom Town");
    expect(provinceInput).toHaveValue("");
    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));
    expect(await screen.findByText("Please select a city from the list")).toBeInTheDocument();
    expect(edgeFunctions.registerVolunteer).not.toHaveBeenCalled();
  });

  it("shows optional Branch field for multi-branch schools/colleges/universities and submits institutionBranch", async () => {
    vi.mocked(edgeFunctions.registerVolunteer).mockResolvedValue({ volunteerId: "v3", volunteerCode: "YR-2026-000003" });
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" />);

    await user.type(screen.getByLabelText("Full name"), "Zainab Ali");
    await user.type(screen.getByLabelText("Phone"), "0300-2222222");
    await user.type(screen.getByLabelText("Date of birth"), "2002-04-10");
    await user.selectOptions(screen.getByLabelText("Gender"), "female");
    await user.type(screen.getByLabelText("City"), "Lahore");

    // Pick multi-branch school
    const instInput = screen.getByLabelText("Institution");
    await user.type(instInput, "Beaconhouse School");
    await user.click(await screen.findByRole("option", { name: /Beaconhouse School System/i }));

    // Optional branch combobox appears
    const branchInput = await screen.findByLabelText(/Branch \/ Campus/i);
    await user.type(branchInput, "Johar Town");
    await user.click(await screen.findByRole("option", { name: /Johar Town Campus, Lahore/i }));

    await user.type(screen.getByLabelText("Degree program"), "A-Levels");
    await user.type(screen.getByLabelText("Emergency contact name"), "Ali Raza");
    await user.type(screen.getByLabelText("Emergency contact phone"), "03009998887");
    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    await waitFor(() => {
      expect(edgeFunctions.registerVolunteer).toHaveBeenCalledWith(
        expect.objectContaining({
          city: "Lahore",
          province: "Punjab",
          country: "Pakistan",
          institution: "Beaconhouse School System",
          institutionBranch: "Johar Town Campus, Lahore",
        }),
        accessToken,
      );
    });
  });

  it("allows selecting Other for a missing institution and optional custom branch", async () => {
    vi.mocked(edgeFunctions.registerVolunteer).mockResolvedValue({ volunteerId: "v4", volunteerCode: "YR-2026-000004" });
    const user = userEvent.setup();
    render(<RegisterForm accessToken={accessToken} email="test@example.com" />);

    await user.type(screen.getByLabelText("Full name"), "Hamza Tariq");
    await user.type(screen.getByLabelText("Phone"), "0300-3333333");
    await user.type(screen.getByLabelText("Date of birth"), "2001-06-15");
    await user.selectOptions(screen.getByLabelText("Gender"), "male");
    await user.type(screen.getByLabelText("City"), "Islamabad");

    const instInput = screen.getByLabelText("Institution");
    await user.type(instInput, "Sunrise Public School");
    await user.click(await screen.findByRole("option", { name: /Other \(not listed\)/i }));

    // Custom institution keeps typed text and exposes optional custom branch input
    expect(screen.getByLabelText("Institution")).toHaveValue("Sunrise Public School");
    await user.type(screen.getByLabelText(/Branch \/ Campus/i), "F-8 Campus");

    await user.type(screen.getByLabelText("Degree program"), "Matric");
    await user.type(screen.getByLabelText("Emergency contact name"), "Tariq Mehmood");
    await user.type(screen.getByLabelText("Emergency contact phone"), "03001112233");
    await user.click(screen.getByRole("button", { name: /save & build portfolio|save details|register/i }));

    await waitFor(() => {
      expect(edgeFunctions.registerVolunteer).toHaveBeenCalledWith(
        expect.objectContaining({
          city: "Islamabad",
          province: "Islamabad Capital Territory",
          country: "Pakistan",
          institution: "Sunrise Public School",
          institutionBranch: "F-8 Campus",
        }),
        accessToken,
      );
    });
  });

  it("shows a Verified pill above the email field by default and Unverified when emailVerified is false", () => {
    const { rerender } = render(<RegisterForm accessToken={accessToken} email="test@example.com" />);
    const emailField = screen.getByLabelText("Email").closest(".field");
    expect(emailField).toHaveTextContent("Verified");

    rerender(<RegisterForm accessToken={accessToken} email="test@example.com" emailVerified={false} />);
    expect(emailField).toHaveTextContent("Unverified");
  });
});
