import { getAdminClient } from "../_shared/supabaseAdmin.ts";
import { corsHeaders, handleCorsPreflight } from "../_shared/cors.ts";
import { endVolunteerImpersonation } from "./handler.ts";

export async function handler(req: Request): Promise<Response> {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  try {
    let input: { impersonationId?: unknown } = {};
    try {
      const body = await req.json();
      if (body && typeof body === "object") input = body as { impersonationId?: unknown };
    } catch {
      input = {};
    }
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) throw new Error("unauthorized");
    const result = await endVolunteerImpersonation(getAdminClient(), authHeader, input);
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
      : message === "log_write_failed"
      ? 500
      : 400;
    return new Response(JSON.stringify({ error: message }), { status, headers: corsHeaders });
  }
}

if (import.meta.main) {
  Deno.serve(handler);
}
