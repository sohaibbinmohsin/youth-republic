import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { SensitiveFieldEditor } from "./SensitiveFieldEditor";
import * as edgeFunctions from "@/lib/edgeFunctions";

vi.mock("@/lib/edgeFunctions");

describe("SensitiveFieldEditor", () => {
  beforeEach(() => {
    vi.mocked(edgeFunctions.updateSensitiveField).mockReset();
  });

  it("shows the current value and saves an edit", async () => {
    vi.mocked(edgeFunctions.updateSensitiveField).mockResolvedValue({ volunteerId: "v1" });
    const onUpdated = vi.fn();
    const user = userEvent.setup();

    render(
      <SensitiveFieldEditor
        fieldName="phone"
        fieldLabel="Phone"
        currentValue="0300-1111111"
        accessToken="session-token"
        onUpdated={onUpdated}
      />,
    );

    const input = screen.getByLabelText("Phone");
    await user.clear(input);
    await user.type(input, "0300-9998888");
    await user.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => {
      expect(edgeFunctions.updateSensitiveField).toHaveBeenCalledWith(
        { fieldName: "phone", newValue: "0300-9998888" },
        "session-token",
      );
      expect(onUpdated).toHaveBeenCalledWith("0300-9998888");
    });
  });

  it("shows friendly error message when id_doc_already_registered occurs", async () => {
    vi.mocked(edgeFunctions.updateSensitiveField).mockRejectedValue(new Error("id_doc_already_registered"));
    const onUpdated = vi.fn();
    const user = userEvent.setup();

    render(
      <SensitiveFieldEditor
        fieldName="id_doc_number"
        fieldLabel="CNIC number"
        currentValue="35202-1111111-1"
        accessToken="session-token"
        onUpdated={onUpdated}
      />,
    );

    const input = screen.getByLabelText("CNIC number");
    await user.clear(input);
    await user.type(input, "35202-2222222-2");
    await user.click(screen.getByRole("button", { name: /^save/i }));

    await waitFor(() => {
      expect(screen.getByText("This identification number is already registered with another account.")).toBeInTheDocument();
      expect(onUpdated).not.toHaveBeenCalled();
    });
  });

  it("shows a Verified tag beside the label without locking the field", () => {
    render(
      <SensitiveFieldEditor
        fieldName="id_doc_number"
        fieldLabel="CNIC number"
        currentValue="35202-1234567-1"
        accessToken="session-token"
        onUpdated={vi.fn()}
        verified
      />,
    );

    const input = screen.getByLabelText("CNIC number");
    expect(input).toHaveValue("35202-1234567-1");
    expect(input).not.toHaveAttribute("readonly");
    const labelRow = input.closest(".field")?.querySelector(".field-verified-label");
    expect(labelRow).toHaveTextContent("CNIC number");
    expect(labelRow).toHaveTextContent("Verified");
    expect(screen.queryByText("Must match your official document.")).not.toBeInTheDocument();
  });

  it("shows the official-document note only while the field is unverified", () => {
    const { rerender } = render(
      <SensitiveFieldEditor
        fieldName="id_doc_number"
        fieldLabel="CNIC number"
        currentValue=""
        accessToken="session-token"
        onUpdated={vi.fn()}
        hint="Must match your official document."
      />,
    );

    expect(screen.getByText("Must match your official document.")).toBeInTheDocument();

    rerender(
      <SensitiveFieldEditor
        fieldName="id_doc_number"
        fieldLabel="CNIC number"
        currentValue="35202-1234567-1"
        accessToken="session-token"
        onUpdated={vi.fn()}
        verified
        hint="Must match your official document."
      />,
    );

    expect(screen.queryByText("Must match your official document.")).not.toBeInTheDocument();
  });
});
