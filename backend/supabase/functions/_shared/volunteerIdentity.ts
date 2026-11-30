// Identity is verified only when the volunteer is active. Rejected is not
// verified: partners get the same "not verified yet" result as a volunteer
// who is still pending, rather than a verified member or a missing id.
export function identityVerificationBlock(
  status: string,
): "volunteer_pending_verification" | "volunteer_not_found" | null {
  if (status === "active") return null;
  if (status === "pending_verification" || status === "rejected") {
    return "volunteer_pending_verification";
  }
  return "volunteer_not_found";
}

export function isVerifiedVolunteer(status: string): boolean {
  return identityVerificationBlock(status) === null;
}
