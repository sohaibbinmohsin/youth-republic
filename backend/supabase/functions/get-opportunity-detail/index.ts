import { getAdminClient } from "../_shared/supabaseAdmin.ts";
import { checkRateLimit } from "../_shared/rateLimit.ts";
import { corsHeaders, handleCorsPreflight } from "../_shared/cors.ts";
import { verifyStaffToken, type StaffClaims } from "../_shared/verifyStaffToken.ts";
import { getOpportunityDetail } from "./handler.ts";

export async function handler(req: Request): Promise<Response> {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const supabase = getAdminClient();
  const ip = req.headers.get("x-forwarded-for") ?? "unknown";

  // Public / anon endpoint (with optional staff Bearer auth): rate-limit per IP
  // so an unauthenticated caller can't hammer the detail page.
  const allowed = await checkRateLimit(supabase, `opp-detail:${ip}`, 300, 3600);
  if (!allowed) {
    return new Response(JSON.stringify({ error: "rate_limited" }), { status: 429, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    const staffClaims: StaffClaims | null = authHeader && authHeader.startsWith("Bearer ")
      ? await verifyStaffToken(authHeader)
      : null;
    const input = await req.json();
    const result = await getOpportunityDetail(supabase, input, staffClaims);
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
      : message === "validation"
      ? 422
      : 400;
    return new Response(JSON.stringify({ error: message }), { status, headers: corsHeaders });
  }
}

if (import.meta.main) Deno.serve(handler);
