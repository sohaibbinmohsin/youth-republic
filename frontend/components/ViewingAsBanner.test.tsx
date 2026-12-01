import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ViewingAsBanner } from "./ViewingAsBanner";

describe("ViewingAsBanner", () => {
  it("shows Viewing as <name> — Exit and calls Exit", async () => {
    const user = userEvent.setup();
    const onExit = vi.fn();
    render(<ViewingAsBanner targetName="Amina Khan" onExit={onExit} />);
    expect(screen.getByRole("status").textContent).toBe("Viewing as Amina Khan — Exit");
    await user.click(screen.getByRole("button", { name: "Exit" }));
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("disables Exit while the session is ending", () => {
    render(<ViewingAsBanner targetName="Amina Khan" onExit={vi.fn()} pending />);
    expect(screen.getByRole("button", { name: "Exiting…" })).toBeDisabled();
  });
});
