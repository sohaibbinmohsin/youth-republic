import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getServerSupabaseClient } from "@/lib/supabase/serverClient";
import { RECOVERY_PENDING_COOKIE, recoveryPendingSetOptions } from "@/lib/recoveryGate";

export const dynamic = "force-dynamic";

/** Marks the current browser session as a password recovery that has not finished. */
export async function POST() {
  const supabase = await getServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const cookieStore = await cookies();
  cookieStore.set(RECOVERY_PENDING_COOKIE, "1", recoveryPendingSetOptions());
  return NextResponse.json({ ok: true });
}
