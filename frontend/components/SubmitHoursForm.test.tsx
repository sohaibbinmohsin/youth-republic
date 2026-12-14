import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { SubmitHoursForm } from "./SubmitHoursForm";
import * as edgeFunctions from "@/lib/edgeFunctions";

vi.mock("@/lib/edgeFunctions");

describe("SubmitHoursForm", () => {
  beforeEach(() => {
    vi.mocked(edgeFunctions.submitHours).mockReset();
    vi.mocked(edgeFunctions.requestAttachmentUpload).mockReset();
    vi.mocked(edgeFunctions.finalizeAttachment).mockReset();
  });

  it("blocks submission and shows field messages when the date or hours are missing", async () => {
    const onSubmitted = vi.fn();
    const user = userEvent.setup();

    render(
      <SubmitHoursForm participationId="p1" opportunityId="opp1" organizationId="org1" accessToken="t" onSubmitted={onSubmitted} />,
    );

    await user.click(screen.getByRole("button", { name: "Submit hours" }));

    expect(screen.getByText(/pick the date you volunteered/i)).toBeInTheDocument();
    expect(screen.getByText(/enter how many hours/i)).toBeInTheDocument();
    expect(edgeFunctions.submitHours).not.toHaveBeenCalled();
    expect(onSubmitted).not.toHaveBeenCalled();

    // Filling the date clears its message.
    await user.type(screen.getByLabelText("Date"), "2026-08-01");
    expect(screen.queryByText(/pick the date you volunteered/i)).not.toBeInTheDocument();
  });

  it("maps a drive-window error from the server to a readable message", async () => {
    vi.mocked(edgeFunctions.submitHours).mockRejectedValue(new Error("drive_not_started"));
    const user = userEvent.setup();

    render(
      <SubmitHoursForm participationId="p1" opportunityId="opp1" organizationId="org1" accessToken="t" onSubmitted={vi.fn()} />,
    );
    await user.type(screen.getByLabelText("Date"), "2026-08-01");
    await user.type(screen.getByLabelText("Hours"), "3");
    await user.click(screen.getByRole("button", { name: "Submit hours" }));

    await waitFor(() =>
      expect(screen.getByText(/drive hasn.t started yet/i)).toBeInTheDocument(),
    );
  });

  it("rejects a date before the drive start or in the future", async () => {
    const user = userEvent.setup();
    render(
      <SubmitHoursForm
        participationId="p1" opportunityId="opp1" organizationId="org1" accessToken="t"
        driveStartAt="2026-06-01T00:00:00Z"
        onSubmitted={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText("Date"), "2026-05-20");
    await user.type(screen.getByLabelText("Hours"), "2");
    await user.click(screen.getByRole("button", { name: "Submit hours" }));
    expect(screen.getByText(/drive started on 1 Jun 2026, 5:00 AM PKT/i)).toBeInTheDocument();
    expect(edgeFunctions.submitHours).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Date"));
    await user.type(screen.getByLabelText("Date"), "2999-01-01");
    await user.click(screen.getByRole("button", { name: "Submit hours" }));
    expect(screen.getByText(/can.t log hours for a future date/i)).toBeInTheDocument();
    expect(edgeFunctions.submitHours).not.toHaveBeenCalled();
  });

  it("submits the date and hours worked", async () => {
    vi.mocked(edgeFunctions.submitHours).mockResolvedValue({ activityHoursId: "ah1" });
    const onSubmitted = vi.fn();
    const user = userEvent.setup();

    render(
      <SubmitHoursForm
        participationId="p1"
        opportunityId="opp1"
        organizationId="org1"
        accessToken="session-token"
        onSubmitted={onSubmitted}
      />,
    );

    await user.type(screen.getByLabelText("Date"), "2026-08-01");
    await user.type(screen.getByLabelText("Hours"), "3");
    await user.click(screen.getByRole("button", { name: "Submit hours" }));

    await waitFor(() => {
      expect(edgeFunctions.submitHours).toHaveBeenCalledWith(
        { participationId: "p1", opportunityId: "opp1", organizationId: "org1", activityDate: "2026-08-01", hoursSubmitted: 3 },
        "session-token",
      );
      expect(onSubmitted).toHaveBeenCalled();
    });
  });

  it("submits an optional 'what you did' note alongside date and hours", async () => {
    vi.mocked(edgeFunctions.submitHours).mockResolvedValue({ activityHoursId: "ah-1" });
    const onSubmitted = vi.fn();
    const user = userEvent.setup();

    render(
      <SubmitHoursForm participationId="p-1" opportunityId="opp-1" organizationId="org-1" accessToken="t" onSubmitted={onSubmitted} />,
    );

    await user.type(screen.getByLabelText("Date"), "2026-02-01");
    await user.type(screen.getByLabelText("Hours"), "3");
    await user.type(screen.getByLabelText(/What you did/i), "Sorted and packed 40 ration hampers.");
    await user.click(screen.getByRole("button", { name: "Submit hours" }));

    await waitFor(() => {
      expect(edgeFunctions.submitHours).toHaveBeenCalledWith(
        {
          participationId: "p-1", opportunityId: "opp-1", organizationId: "org-1",
          activityDate: "2026-02-01", hoursSubmitted: 3, note: "Sorted and packed 40 ration hampers.",
        },
        "t",
      );
    });
  });

  it("shows an optional photo field with a plus button and submits hours without one", async () => {
    vi.mocked(edgeFunctions.submitHours).mockResolvedValue({ activityHoursId: "ah1" });
    const user = userEvent.setup();
    render(
      <SubmitHoursForm participationId="p1" opportunityId="opp1" organizationId="org1" accessToken="t" onSubmitted={vi.fn()} />,
    );

    expect(screen.getByLabelText(/photo \(optional\)/i)).toHaveAttribute("type", "file");
    expect(screen.getByLabelText("Add photo")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Date"), "2026-08-01");
    await user.type(screen.getByLabelText("Hours"), "2");
    await user.click(screen.getByRole("button", { name: "Submit hours" }));

    await waitFor(() => expect(edgeFunctions.submitHours).toHaveBeenCalled());
    const [payload] = vi.mocked(edgeFunctions.submitHours).mock.calls[0];
    expect(payload.attachmentIds).toBeUndefined();
    expect(edgeFunctions.requestAttachmentUpload).not.toHaveBeenCalled();
  });

  it("uploads an optional JPEG as a session photo, opens lightbox on thumbnail click, and attaches it to the claim", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
    const prevCreateObjectURL = URL.createObjectURL;
    URL.createObjectURL = vi.fn().mockReturnValue("blob:shift-preview");
    try {
    vi.mocked(edgeFunctions.requestAttachmentUpload).mockResolvedValue({
      attachmentId: "att-photo",
      uploadUrl: "https://storage.example/session-photos/put",
      storagePath: "activity_hours/placeholder/att-photo.jpg",
    });
    vi.mocked(edgeFunctions.finalizeAttachment).mockResolvedValue({ ok: true });
    vi.mocked(edgeFunctions.submitHours).mockResolvedValue({ activityHoursId: "ah1" });
    const onSubmitted = vi.fn();
    const user = userEvent.setup();

    render(
      <SubmitHoursForm
        participationId="p1"
        opportunityId="opp1"
        organizationId="org1"
        accessToken="session-token"
        onSubmitted={onSubmitted}
      />,
    );

    const file = new File(["jpeg-bytes"], "shift.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText(/photo \(optional\)/i), file);

    // Thumbnail opens lightbox when clicked
    const thumbBtn = screen.getByRole("button", { name: "View shift.jpg" });
    expect(thumbBtn).toBeInTheDocument();
    await user.click(thumbBtn);
    expect(screen.getByRole("dialog", { name: "shift.jpg" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close photo preview" }));
    expect(screen.queryByRole("dialog", { name: "shift.jpg" })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Date"), "2026-08-01");
    await user.type(screen.getByLabelText("Hours"), "3");
    await user.click(screen.getByRole("button", { name: "Submit hours" }));

    await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    expect(edgeFunctions.requestAttachmentUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: "session_photo",
        ownerType: "activity_hours",
        mimeType: "image/jpeg",
        sizeBytes: file.size,
        originalFilename: "shift.jpg",
      }),
      "session-token",
    );
    const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe("https://storage.example/session-photos/put");
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(file);
    expect(edgeFunctions.finalizeAttachment).toHaveBeenCalledWith({ attachmentId: "att-photo" }, "session-token");
    expect(edgeFunctions.submitHours).toHaveBeenCalledWith(
      expect.objectContaining({
        participationId: "p1",
        activityDate: "2026-08-01",
        hoursSubmitted: 3,
        attachmentIds: ["att-photo"],
      }),
      "session-token",
    );
    } finally {
      URL.createObjectURL = prevCreateObjectURL;
    }
  });

  it("rejects a photo that is not a JPEG, PNG, or WebP", () => {
    render(
      <SubmitHoursForm participationId="p1" opportunityId="opp1" organizationId="org1" accessToken="t" onSubmitted={vi.fn()} />,
    );

    fireEvent.change(screen.getByLabelText(/photo \(optional\)/i), {
      target: { files: [new File(["gif"], "anim.gif", { type: "image/gif" })] },
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/jpeg, png, or webp/i);
    expect(edgeFunctions.requestAttachmentUpload).not.toHaveBeenCalled();
  });

  it("rejects a photo over 8 MB", () => {
    render(
      <SubmitHoursForm participationId="p1" opportunityId="opp1" organizationId="org1" accessToken="t" onSubmitted={vi.fn()} />,
    );

    const oversized = new File(["x"], "huge.jpg", { type: "image/jpeg" });
    Object.defineProperty(oversized, "size", { value: 8 * 1024 * 1024 + 1 });
    fireEvent.change(screen.getByLabelText(/photo \(optional\)/i), { target: { files: [oversized] } });
    expect(screen.getByRole("alert")).toHaveTextContent(/8 MB/);
    expect(edgeFunctions.requestAttachmentUpload).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "View huge.jpg" })).not.toBeInTheDocument();
  });

  it("does not log the hours when the photo upload fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 403 })));
    vi.mocked(edgeFunctions.requestAttachmentUpload).mockResolvedValue({
      attachmentId: "att-photo",
      uploadUrl: "https://storage.example/session-photos/put",
      storagePath: "activity_hours/placeholder/att-photo.jpg",
    });
    const onSubmitted = vi.fn();
    const user = userEvent.setup();

    render(
      <SubmitHoursForm participationId="p1" opportunityId="opp1" organizationId="org1" accessToken="t" onSubmitted={onSubmitted} />,
    );

    await user.upload(screen.getByLabelText(/photo \(optional\)/i), new File(["jpeg"], "shift.jpg", { type: "image/jpeg" }));
    await user.type(screen.getByLabelText("Date"), "2026-08-01");
    await user.type(screen.getByLabelText("Hours"), "3");
    await user.click(screen.getByRole("button", { name: "Submit hours" }));

    expect(await screen.findByText(/photo could not be uploaded/i)).toBeInTheDocument();
    expect(edgeFunctions.finalizeAttachment).not.toHaveBeenCalled();
    expect(edgeFunctions.submitHours).not.toHaveBeenCalled();
    expect(onSubmitted).not.toHaveBeenCalled();
  });

  it("maps volunteer_unverified from the server to a readable verification message above the submit button", async () => {
    vi.mocked(edgeFunctions.submitHours).mockRejectedValue(new Error("volunteer_unverified"));
    const user = userEvent.setup();

    render(
      <SubmitHoursForm participationId="p1" opportunityId="opp1" organizationId="org1" accessToken="t" onSubmitted={vi.fn()} />,
    );
    await user.type(screen.getByLabelText("Date"), "2026-08-01");
    await user.type(screen.getByLabelText("Hours"), "3");
    const submitBtn = screen.getByRole("button", { name: "Submit hours" });
    await user.click(submitBtn);

    const errEl = await screen.findByText(/profile must be verified before you can log hours/i);
    expect(errEl).toBeInTheDocument();
    expect(errEl.compareDocumentPosition(submitBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
