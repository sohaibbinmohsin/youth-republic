type OAuthAvatarUser = {
  user_metadata?: {
    avatar_url?: unknown;
    picture?: unknown;
  } | null;
} | null | undefined;

export function getOAuthAvatarUrl(user: OAuthAvatarUser): string | null {
  const raw = user?.user_metadata?.avatar_url ?? user?.user_metadata?.picture;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("https://")) return null;
  return trimmed;
}
