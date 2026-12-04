import { getAdminClient } from "../_shared/supabaseAdmin.ts";
import { checkRateLimit } from "../_shared/rateLimit.ts";
import { verifyStaffToken } from "../_shared/verifyStaffToken.ts";
import { corsHeaders, handleCorsPreflight } from "../_shared/cors.ts";
import { verifyVolunteer } from "./handler.ts";

export async function handler(req: Request): Promise<Response> {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const supabase = getAdminClient();
  const ip = req.headers.get("x-forwarded-for") ?? "unknown";

  // Staff identity-review action: ~120 decisions/hour/IP is generous for a
  // human working a queue while still capping a runaway client.
  const allowed = await checkRateLimit(supabase, `verify-vol:${ip}`, 120, 3600);
  if (!allowed) {
    return new Response(JSON.stringify({ error: "rate_limited" }), { status: 429, headers: corsHeaders });
  }

  try {
    const claims = await verifyStaffToken(req.headers.get("Authorization"));
    const input = await req.json();
    // Loaded only when R2 is configured, so a preflight does not import the
    // storage client.
    const storage = Deno.env.get("R2_BUCKET_URL")
      ? (await import("../_shared/r2.ts")).buildR2Client()
      : undefined;
    const result = await verifyVolunteer(supabase, claims, input, storage);
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown_error";
    const status = message === "unauthorized"
      ? 401
      : message === "forbidden"
      ? 403
      : message === "not_found"
      ? 404
      : message === "already_verified"
      ? 409
      : message === "reason_required" ||
          message === "bad_decision" ||
          message === "bad_method" ||
          message === "volunteer_inactive"
      ? 422
      : 400;
    return new Response(JSON.stringify({ error: message }), { status, headers: corsHeaders });
  }
}

if (import.meta.main) {
  Deno.serve(handler);
}
