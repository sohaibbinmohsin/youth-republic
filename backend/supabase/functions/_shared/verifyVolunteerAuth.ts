import { SupabaseClient } from "@supabase/supabase-js";

export async function verifyVolunteerAuthUser(
  supabase: SupabaseClient,
  authHeader: string | null,
): Promise<{ authUserId: string; emailConfirmedAt: string | null }> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new Error("unauthorized");
  }
  const token = authHeader.slice("Bearer ".length);
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    throw new Error("unauthorized");
  }
  return {
    authUserId: data.user.id,
    emailConfirmedAt: data.user.email_confirmed_at ?? null,
  };
}

export async function verifyVolunteerToken(
  supabase: SupabaseClient,
  authHeader: string | null,
): Promise<{ volunteerId: string; authUserId: string; emailConfirmedAt: string | null }> {
  const { authUserId, emailConfirmedAt } = await verifyVolunteerAuthUser(supabase, authHeader);
  const { data: volunteer, error } = await supabase
    .from("volunteers")
    .select("id")
    .eq("auth_user_id", authUserId)
    .single();
  if (error || !volunteer) {
    throw new Error("unauthorized");
  }
  return { volunteerId: volunteer.id, authUserId, emailConfirmedAt };
}
