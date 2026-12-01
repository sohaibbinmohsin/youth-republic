import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ForgotPasswordLoading from "@/app/forgot-password/loading";
import ResetPasswordLoading from "@/app/reset-password/loading";
import HubLoading from "@/app/(hub)/loading";

describe("auth route loading", () => {
  it("does not show the home page skeleton while reset password loads", () => {
    for (const Loading of [ForgotPasswordLoading, ResetPasswordLoading]) {
      const { container, unmount } = render(<Loading />);
      expect(container.querySelector("[data-route='hub']")).toBeNull();
      expect(container.querySelector(".cards")).toBeNull();
      expect(container.querySelector("[aria-label='Loading account page']")).not.toBeNull();
      unmount();
    }
  });

  it("keeps the opportunity skeleton on the home route", () => {
    const { container } = render(<HubLoading />);
    expect(container.querySelector("[data-route='hub']")).not.toBeNull();
  });
});
