import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { PortfolioDateOfBirthField } from "./PortfolioDateOfBirthField";
import * as edgeFunctions from "@/lib/edgeFunctions";

vi.mock("@/lib/edgeFunctions");

describe("PortfolioDateOfBirthField", () => {
  beforeEach(() => {
    vi.mocked(edgeFunctions.updateSensitiveField).mockReset();
  });

  it("keeps an unverified date editable and saves it", async () => {
    vi.mocked(edgeFunctions.updateSensitiveField).mockResolvedValue({ volunteerId: "vol-1" });
    const onUpdated = vi.fn();
    const user = userEvent.setup();

    render(
      <PortfolioDateOfBirthField
        currentValue="2001-01-01"
        accessToken="t"
        verified={false}
        onUpdated={onUpdated}
      />,
    );

    const input = screen.getByLabelText("Date of birth");
    expect(input).not.toHaveAttribute("readonly");
    expect(screen.getByText("Unverified")).toBeInTheDocument();
    expect(screen.getByText("Must match your official document.")).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, "02/02/2002");
    await user.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => {
      expect(edgeFunctions.updateSensitiveField).toHaveBeenCalledWith(
        { fieldName: "dob", newValue: "2002-02-02" },
        "t",
      );
      expect(onUpdated).toHaveBeenCalledWith("2002-02-02");
    });
  });

  it("shows a verified date as read-only and keeps it on screen", () => {
    render(
      <PortfolioDateOfBirthField
        currentValue="1999-06-15"
        accessToken="t"
        verified
        onUpdated={vi.fn()}
      />,
    );

    const input = screen.getByLabelText("Date of birth");
    expect(input).toHaveValue("15/06/1999");
    expect(input).toHaveAttribute("readonly");
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.queryByText("Unverified")).not.toBeInTheDocument();
    expect(screen.queryByText("Must match your official document.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /save/i })).not.toBeInTheDocument();
  });
});
