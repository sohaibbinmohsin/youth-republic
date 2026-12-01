import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getServerSupabaseClient } from "@/lib/supabase/serverClient";
import { validatePassword } from "@/lib/passwordUtils";
import { RECOVERY_PENDING_COOKIE, recoveryPendingClearOptions } from "@/lib/recoveryGate";

export const dynamic = "force-dynamic";

/** Saves the new password, then lifts the recovery lock. */
export async function POST(request: Request) {
  let password = "";
  try {
    const body = await request.json();
    password = typeof body?.password === "string" ? body.password : "";
  } catch {
    password = "";
  }

  const check = validatePassword(password);
  if (!check.isValid) {
    return NextResponse.json({ error: check.errorMessage || "Password does not meet requirements" }, { status: 400 });
  }

  const supabase = await getServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "This reset link is invalid or has expired." }, { status: 401 });
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return NextResponse.json({ error: error.message || "Failed to update password. Please try again." }, { status: 400 });
  }

  const cookieStore = await cookies();
  cookieStore.set(RECOVERY_PENDING_COOKIE, "", recoveryPendingClearOptions());
  return NextResponse.json({ ok: true });
}
