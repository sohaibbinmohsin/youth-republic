import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { GuardianConsentEditor } from "./GuardianConsentEditor";
import * as edgeFunctions from "@/lib/edgeFunctions";

vi.mock("@/lib/edgeFunctions");

describe("GuardianConsentEditor", () => {
  beforeEach(() => {
    vi.mocked(edgeFunctions.updateSensitiveField).mockReset();
  });

  it("renders guardian card, shows card-styled actions below the card when edited, and saves via updateSensitiveField", async () => {
    vi.mocked(edgeFunctions.updateSensitiveField).mockResolvedValue({ volunteerId: "vol-1" });
    const onUpdated = vi.fn();
    const user = userEvent.setup();

    render(
      <GuardianConsentEditor
        currentValue={{
          guardianName: "Mohsin Aziz",
          guardianContact: "0321-8748674",
          guardianConsent: true,
        }}
        accessToken="tok"
        onUpdated={onUpdated}
      />,
    );

    expect(screen.getByLabelText("Guardian name")).toHaveValue("Mohsin Aziz");
    expect(screen.getByLabelText("Guardian contact")).toHaveValue("0321-8748674");
    expect(screen.getByLabelText("Guardian consent")).toBeChecked();
    expect(document.querySelector(".field-actions--card")).toBeNull();

    await user.clear(screen.getByLabelText("Guardian name"));
    await user.type(screen.getByLabelText("Guardian name"), "Fatima Aziz");

    const actions = document.querySelector(".field-actions.field-actions--card");
    const card = document.querySelector(".guardian-card");
    expect(actions).not.toBeNull();
    expect(card).not.toBeNull();
    expect(card!.contains(actions)).toBe(false);
    expect(card!.compareDocumentPosition(actions!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(edgeFunctions.updateSensitiveField).toHaveBeenCalledWith(
        {
          fieldName: "guardian",
          newValue: {
            guardianName: "Fatima Aziz",
            guardianContact: "0321-8748674",
            guardianConsent: true,
          },
        },
        "tok",
      );
      expect(onUpdated).toHaveBeenCalledWith({
        guardianName: "Fatima Aziz",
        guardianContact: "0321-8748674",
        guardianConsent: true,
      });
    });
  });

  it("blocks saving when guardian name, contact, or consent is missing and supports revert", async () => {
    const user = userEvent.setup();
    render(
      <GuardianConsentEditor
        currentValue={{
          guardianName: "Mohsin Aziz",
          guardianContact: "0321-8748674",
          guardianConsent: true,
        }}
        accessToken="tok"
        onUpdated={vi.fn()}
      />,
    );

    await user.click(screen.getByLabelText("Guardian consent"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(screen.getByText("Guardian consent is required for volunteers under 18")).toBeInTheDocument();
    expect(edgeFunctions.updateSensitiveField).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.getByLabelText("Guardian consent")).toBeChecked();
    expect(document.querySelector(".field-actions--card")).toBeNull();
  });
});
