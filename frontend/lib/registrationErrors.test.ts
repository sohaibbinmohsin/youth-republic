import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { describeApiError, scrollToFirstFormError } from "./registrationErrors";

describe("describeApiError", () => {
  it("maps duplicate unique-field errors to their specific field and friendly message", () => {
    expect(describeApiError("id_doc_already_registered")).toEqual({
      fieldErrors: {
        idDocNumber: "This identification number is already registered with another account.",
      },
      message: "This identification number is already registered with another account.",
    });

    expect(describeApiError("phone_already_registered")).toEqual({
      fieldErrors: {
        phone: "This phone number is already registered with another account.",
      },
      message: "This phone number is already registered with another account.",
    });

    expect(describeApiError("email_already_registered")).toEqual({
      fieldErrors: {
        email: "This email address is already registered with another account.",
      },
      message: "This email address is already registered with another account.",
    });
  });

  it("maps form-level errors without field mappings", () => {
    expect(describeApiError("volunteer_profile_exists")).toEqual({
      fieldErrors: {},
      message: "A volunteer profile already exists for your account. Please refresh the page and try again.",
    });
    expect(describeApiError("opportunity_unavailable")).toEqual({
      fieldErrors: {},
      message: "This opportunity is no longer accepting applications.",
    });
    expect(describeApiError("already_applied")).toEqual({
      fieldErrors: {},
      message: "You have already applied to this opportunity. Each volunteer can only apply once.",
    });
    expect(describeApiError("already_selected")).toEqual({
      fieldErrors: {},
      message: "You have already been selected for this opportunity. Each volunteer can only apply once.",
    });
    expect(describeApiError("already_rejected")).toEqual({
      fieldErrors: {},
      message: "Your previous application for this opportunity was not selected. Each volunteer can only apply once.",
    });
    expect(describeApiError("already_withdrawn")).toEqual({
      fieldErrors: {},
      message: "You have already applied to and withdrawn from this opportunity. Each volunteer can only apply once.",
    });
    expect(describeApiError("already_waitlisted")).toEqual({
      fieldErrors: {},
      message: "You are already on the waitlist for this opportunity. Each volunteer can only apply once.",
    });
  });

  it("falls back to a safe generic message for unknown error codes", () => {
    expect(describeApiError("unexpected_internal_code")).toEqual({
      fieldErrors: {},
      message: "Something went wrong. Please try again.",
    });
  });
});

describe("scrollToFirstFormError", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = "";
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("scrolls to and focuses the first field-level error even when a top alert banner is present", () => {
    document.body.innerHTML = `
      <form>
        <div role="alert">Please fix the highlighted fields.</div>
        <div class="field has-error">
          <input id="phone" />
        </div>
      </form>
    `;
    const alert = document.querySelector("[role='alert']") as HTMLElement;
    const field = document.querySelector(".has-error") as HTMLElement;
    const input = document.getElementById("phone") as HTMLInputElement;
    const alertScroll = vi.fn();
    const fieldScroll = vi.fn();
    const inputFocus = vi.fn();
    alert.scrollIntoView = alertScroll;
    field.scrollIntoView = fieldScroll;
    input.focus = inputFocus;

    scrollToFirstFormError();
    vi.advanceTimersByTime(60);

    expect(fieldScroll).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    expect(inputFocus).toHaveBeenCalledWith({ preventScroll: true });
    expect(alertScroll).not.toHaveBeenCalled();
  });

  it("falls back to the alert banner when there are no field-level errors", () => {
    document.body.innerHTML = `
      <form>
        <div role="alert">This opportunity is no longer accepting applications.</div>
      </form>
    `;
    const alert = document.querySelector("[role='alert']") as HTMLElement;
    const alertScroll = vi.fn();
    alert.scrollIntoView = alertScroll;

    scrollToFirstFormError();
    vi.advanceTimersByTime(60);

    expect(alertScroll).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
  });
});
