import { cookies } from "next/headers";
import { getServerSupabaseClient } from "@/lib/supabase/serverClient";
import { NextResponse } from "next/server";
import { RECOVERY_PENDING_COOKIE, recoveryPendingClearOptions } from "@/lib/recoveryGate";

async function endSession() {
  try {
    const supabase = await getServerSupabaseClient();
    await supabase.auth.signOut();
  } finally {
    const cookieStore = await cookies();
    cookieStore.set(RECOVERY_PENDING_COOKIE, "", recoveryPendingClearOptions());
  }
}

export async function GET(request: Request) {
  try {
    await endSession();
  } catch {
    // ignore
  }
  const url = new URL("/login", request.url);
  return NextResponse.redirect(url);
}

export async function POST(request: Request) {
  try {
    await endSession();
  } catch {
    // ignore
  }
  const url = new URL("/login", request.url);
  return NextResponse.redirect(url);
}
