import { getAdminClient } from "../_shared/supabaseAdmin.ts";
import { checkRateLimit } from "../_shared/rateLimit.ts";
import { verifyStaffToken } from "../_shared/verifyStaffToken.ts";
import { corsHeaders, handleCorsPreflight } from "../_shared/cors.ts";
import { requestClientMeta } from "../_shared/volunteerImpersonationToken.ts";
import { startVolunteerImpersonation } from "./handler.ts";

export async function handler(req: Request): Promise<Response> {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  try {
    const claims = await verifyStaffToken(req.headers.get("Authorization"));
    if (!claims.platformOwner) throw new Error("forbidden");
    const supabase = getAdminClient();
    const ip = req.headers.get("x-forwarded-for") ?? "unknown";
    const allowed = await checkRateLimit(supabase, `vol-view-as:${claims.staffId}:${ip}`, 30, 3600);
    if (!allowed) {
      return new Response(JSON.stringify({ error: "rate_limited" }), { status: 429, headers: corsHeaders });
    }
    const input = await req.json();
    const result = await startVolunteerImpersonation(
      supabase,
      {
        staffId: claims.staffId,
        platformOwner: claims.platformOwner,
        impersonating: Boolean(claims.impersonating),
        writesBlocked: Boolean(claims.writesBlocked),
        actorType: claims.actorType,
      },
      input,
      requestClientMeta(req.headers),
    );
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown_error";
    const status = message === "unauthorized"
      ? 401
      : message === "forbidden" || message === "writes_blocked"
      ? 403
      : message === "not_found"
      ? 404
      : message === "reason_required" || message === "reason_too_long" || message === "volunteer_required"
      ? 422
      : message === "token_mint_failed" || message === "log_write_failed"
      ? 500
      : 400;
    return new Response(JSON.stringify({ error: message }), { status, headers: corsHeaders });
  }
}

if (import.meta.main) {
  Deno.serve(handler);
}
