export const UNVERIFIED_APPLY_MESSAGE =
  "Verify your email before submitting an application. Open the confirmation link we sent, or resend it from Portfolio details.";

type ConfirmableUser = {
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
} | null | undefined;

export function isEmailVerified(user: ConfirmableUser): boolean {
  if (!user) return false;
  const stamp = user.email_confirmed_at ?? user.confirmed_at;
  return typeof stamp === "string" && stamp.length > 0;
}
