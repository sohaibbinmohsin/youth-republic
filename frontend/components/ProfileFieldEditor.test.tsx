import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ProfileFieldEditor } from "./ProfileFieldEditor";
import * as edgeFunctions from "@/lib/edgeFunctions";

vi.mock("@/lib/edgeFunctions");

describe("ProfileFieldEditor", () => {
  beforeEach(() => {
    vi.mocked(edgeFunctions.updateProfileField).mockReset();
  });

  it("saves a string field via updateProfileField", async () => {
    vi.mocked(edgeFunctions.updateProfileField).mockResolvedValue({ volunteerId: "vol-1" });
    const onUpdated = vi.fn();
    const user = userEvent.setup();

    render(<ProfileFieldEditor fieldName="institution" fieldLabel="Institution" currentValue="LUMS" accessToken="t" onUpdated={onUpdated} />);

    await user.clear(screen.getByLabelText("Institution"));
    await user.type(screen.getByLabelText("Institution"), "IBA");
    await user.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => {
      expect(edgeFunctions.updateProfileField).toHaveBeenCalledWith({ fieldName: "institution", newValue: "IBA" }, "t");
      expect(onUpdated).toHaveBeenCalledWith("IBA", { volunteerId: "vol-1" });
    });
  });
});

describe("ProfileFieldEditor — dataset + required + strict", () => {
  beforeEach(() => vi.mocked(edgeFunctions.updateProfileField).mockReset());

  it("renders a typeahead when given a dataset and blocks an empty required save", async () => {
    const onUpdated = vi.fn();
    const user = userEvent.setup();
    render(
      <ProfileFieldEditor
        fieldName="city"
        fieldLabel="City"
        currentValue="Lahore"
        accessToken="t"
        dataset={[{ id: "khi", label: "Karachi" }, { id: "isb", label: "Islamabad" }]}
        required
        onUpdated={onUpdated}
      />,
    );

    const input = screen.getByLabelText("City");
    await user.clear(input);
    await user.click(screen.getByRole("button", { name: /^save/i }));

    expect(screen.getByText("City is required.")).toBeInTheDocument();
    expect(edgeFunctions.updateProfileField).not.toHaveBeenCalled();
  });

  it("blocks saving arbitrary text in strict mode", async () => {
    const onUpdated = vi.fn();
    const user = userEvent.setup();
    render(
      <ProfileFieldEditor
        fieldName="city"
        fieldLabel="City"
        currentValue="Lahore"
        accessToken="t"
        dataset={[{ id: "lahore", label: "Lahore" }, { id: "karachi", label: "Karachi" }]}
        strict
        required
        onUpdated={onUpdated}
      />,
    );

    const input = screen.getByLabelText("City");
    await user.clear(input);
    await user.type(input, "Atlantis");
    await user.click(screen.getByRole("button", { name: /^save/i }));

    expect(screen.getByText("Please select a valid city from the list.")).toBeInTheDocument();
    expect(edgeFunctions.updateProfileField).not.toHaveBeenCalled();
  });

  it("renders CustomSelect when given options and saves the chosen option", async () => {
    vi.mocked(edgeFunctions.updateProfileField).mockResolvedValue({ volunteerId: "vol-1" });
    const onUpdated = vi.fn();
    const user = userEvent.setup();
    render(
      <ProfileFieldEditor
        fieldName="gender"
        fieldLabel="Gender"
        currentValue="female"
        accessToken="t"
        options={[
          { value: "female", label: "Female" },
          { value: "male", label: "Male" },
        ]}
        required
        onUpdated={onUpdated}
      />,
    );

    const trigger = screen.getByRole("combobox", { name: "Gender" });
    expect(trigger).toHaveTextContent("Female");
    await user.click(trigger);
    await user.click(screen.getByRole("option", { name: "Male" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(edgeFunctions.updateProfileField).toHaveBeenCalledWith(
        { fieldName: "gender", newValue: "male" },
        "t",
      );
      expect(onUpdated).toHaveBeenCalledWith("male", { volunteerId: "vol-1" });
    });
  });
});
