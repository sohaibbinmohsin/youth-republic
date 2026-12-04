import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import {
  InstitutionBranchFields,
  type InstitutionBranchValue,
} from "./InstitutionBranchFields";

function ControlledInstitutionBranch({
  initialInstitution = "",
  initialBranch = "",
  onSpy,
}: {
  initialInstitution?: string;
  initialBranch?: string;
  onSpy?: (val: InstitutionBranchValue) => void;
}) {
  const [institution, setInstitution] = useState(initialInstitution);
  const [institutionBranch, setInstitutionBranch] = useState(initialBranch);

  return (
    <InstitutionBranchFields
      id="institution"
      institution={institution}
      institutionBranch={institutionBranch}
      onChange={(next) => {
        setInstitution(next.institution);
        setInstitutionBranch(next.institutionBranch);
        onSpy?.(next);
      }}
    />
  );
}

describe("InstitutionBranchFields", () => {
  it("shows optional branch field only when selected institution has branches and resets branch when switching institutions", async () => {
    const onSpy = vi.fn();
    const user = userEvent.setup();
    render(<ControlledInstitutionBranch onSpy={onSpy} />);

    // Single-campus university: no branch field shown
    const instInput = screen.getByLabelText("Institution");
    await user.type(instInput, "LUMS");
    await user.click(await screen.findByRole("option", { name: /Lahore University of Management Sciences/i }));
    expect(screen.queryByLabelText(/Branch \/ Campus/i)).not.toBeInTheDocument();

    // Switch to multi-campus college (Beaconhouse College Programme): branch field appears
    await user.clear(instInput);
    await user.type(instInput, "BCP");
    await user.click(await screen.findByRole("option", { name: /Beaconhouse College Programme/i }));

    const branchInput = await screen.findByLabelText(/Branch \/ Campus/i);
    await user.type(branchInput, "Gulberg");
    await user.click(await screen.findByRole("option", { name: /Gulberg Campus, Lahore/i }));
    expect(branchInput).toHaveValue("Gulberg Campus, Lahore");

    // Switching back to a single-campus university clears the old branch
    await user.clear(instInput);
    await user.type(instInput, "LUMS");
    await user.click(await screen.findByRole("option", { name: /Lahore University of Management Sciences/i }));
    expect(screen.queryByLabelText(/Branch \/ Campus/i)).not.toBeInTheDocument();
    expect(onSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        institution: "Lahore University of Management Sciences",
        institutionBranch: "",
      }),
    );
  });

  it("finds institutions and branches via aliases and spelling variants (e.g. SMIU, PAF Chapter)", async () => {
    const onSpy = vi.fn();
    const user = userEvent.setup();
    render(<ControlledInstitutionBranch onSpy={onSpy} />);

    const instInput = screen.getByLabelText("Institution");
    await user.type(instInput, "smiu");
    await user.click(
      await screen.findByRole("option", { name: /Sindh Madressatul Islam University/i }),
    );
    expect(instInput).toHaveValue("Sindh Madressatul Islam University");

    // Switch to The City School via alias "TCS" and search branch via alias "PAF Chapter"
    await user.clear(instInput);
    await user.type(instInput, "tcs");
    await user.click(await screen.findByRole("option", { name: /The City School/i }));

    const branchInput = await screen.findByLabelText(/Branch \/ Campus/i);
    await user.type(branchInput, "PAF Chapter");
    await user.click(await screen.findByRole("option", { name: /PAF Campus, Karachi/i }));
    expect(onSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        institution: "The City School",
        institutionBranch: "PAF Campus, Karachi",
      }),
    );
  });

  it("supports selecting Other for branch on a known multi-branch school", async () => {
    const onSpy = vi.fn();
    const user = userEvent.setup();
    render(<ControlledInstitutionBranch onSpy={onSpy} />);

    const instInput = screen.getByLabelText("Institution");
    await user.type(instInput, "LGS");
    await user.click(await screen.findByRole("option", { name: /Lahore Grammar School/i }));

    const branchInput = await screen.findByLabelText(/Branch \/ Campus/i);
    await user.type(branchInput, "New Phase 9 Campus");
    await user.click(await screen.findByRole("option", { name: /Other branch \/ campus/i }));

    expect(screen.getByLabelText(/Branch \/ Campus/i)).toHaveValue("New Phase 9 Campus");
    expect(onSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        institution: "Lahore Grammar School",
        institutionBranch: "New Phase 9 Campus",
        isOtherInstitution: false,
        isOtherBranch: true,
      }),
    );
  });

  it("initializes legacy unlisted institutions in Other mode without losing the value", async () => {
    const user = userEvent.setup();
    render(<ControlledInstitutionBranch initialInstitution="Legacy Local Academy" />);

    expect(screen.getByLabelText("Institution")).toHaveValue("Legacy Local Academy");
    expect(screen.getByRole("button", { name: "Choose from list" })).toBeInTheDocument();

    // User can switch back to choosing from the official list
    await user.click(screen.getByRole("button", { name: "Choose from list" }));
    expect(screen.getByLabelText("Institution")).toHaveValue("");
  });
});
