import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { AutocompleteInput, type AutocompleteInputProps } from "./AutocompleteInput";
import { CITIES } from "@/lib/formDatasets";

function ControlledAutocomplete({
  onChangeSpy,
  ...rest
}: {
  onChangeSpy: (val: string) => void;
} & Partial<AutocompleteInputProps>) {
  const [value, setValue] = useState("");
  return (
    <AutocompleteInput
      id="city"
      value={value}
      onChange={(val) => {
        setValue(val);
        onChangeSpy(val);
      }}
      dataset={CITIES}
      placeholder="e.g. Lahore"
      {...rest}
    />
  );
}

describe("AutocompleteInput", () => {
  it("displays similarity suggestions as user types and lets user pick an option", async () => {
    const onChangeSpy = vi.fn();
    const onSelectItem = vi.fn();
    const user = userEvent.setup();
    render(<ControlledAutocomplete onChangeSpy={onChangeSpy} onSelectItem={onSelectItem} />);

    const input = screen.getByPlaceholderText("e.g. Lahore");
    await user.type(input, "Lah");

    const option = await screen.findByRole("option", { name: /Lahore/i });
    expect(option).toBeInTheDocument();

    await user.click(option);
    expect(onChangeSpy).toHaveBeenLastCalledWith("Lahore");
    expect(onSelectItem).toHaveBeenCalledWith(expect.objectContaining({ label: "Lahore", secondary: "Punjab" }));
    expect(input).toHaveValue("Lahore");
  });

  it("shows empty notice and triggers onInvalidBlur in strict mode when input is not in the list", async () => {
    const onChangeSpy = vi.fn();
    const onInvalidBlur = vi.fn();
    const user = userEvent.setup();
    render(
      <div>
        <ControlledAutocomplete
          onChangeSpy={onChangeSpy}
          strict
          onInvalidBlur={onInvalidBlur}
          emptyMessage="No matching city found"
        />
        <button type="button">Outside</button>
      </div>,
    );

    const input = screen.getByPlaceholderText("e.g. Lahore");
    await user.type(input, "Atlantis");
    expect(screen.getByText("No matching city found")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Outside" }));
    expect(onInvalidBlur).toHaveBeenCalledWith("Atlantis");
  });

  it("renders a selectable Other option even when no dataset item matches", async () => {
    const onChangeSpy = vi.fn();
    const onSelectOther = vi.fn();
    const user = userEvent.setup();
    render(
      <ControlledAutocomplete
        onChangeSpy={onChangeSpy}
        strict
        otherOptionLabel="Other (not listed)"
        onSelectOther={onSelectOther}
      />,
    );

    const input = screen.getByPlaceholderText("e.g. Lahore");
    await user.type(input, "My Missing School");

    const otherOption = await screen.findByRole("option", { name: /Other \(not listed\)/i });
    await user.click(otherOption);
    expect(onSelectOther).toHaveBeenCalledWith("My Missing School");
  });
});
