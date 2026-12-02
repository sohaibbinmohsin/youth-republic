import { create, getNumericDate, verify } from "https://deno.land/x/djwt@v3.0.2/mod.ts";

export const HOURS_APPROVAL_PURPOSE = "hours_approval";
const GRANT_TTL_SECONDS = 5 * 60;

async function signingKey(usages: KeyUsage[]): Promise<CryptoKey> {
  const secret = Deno.env.get("STAFF_JWT_SECRET");
  if (!secret) throw new Error("forbidden");
  return await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages,
  );
}

export async function signHoursApprovalGrant(activityHoursId: string, staffId: string): Promise<string> {
  return await create({ alg: "HS256", typ: "JWT" }, {
    purpose: HOURS_APPROVAL_PURPOSE,
    activity_hours_id: activityHoursId,
    staff_id: staffId,
    exp: getNumericDate(GRANT_TTL_SECONDS),
  }, await signingKey(["sign"]));
}

export async function assertHoursApprovalGrant(
  token: string | undefined,
  activityHoursId: string,
  staffId: string,
): Promise<void> {
  if (!token) throw new Error("forbidden");
  let payload: Record<string, unknown>;
  try {
    payload = await verify(token, await signingKey(["verify"])) as Record<string, unknown>;
  } catch (err) {
    if (err instanceof Error && err.message === "forbidden") throw err;
    throw new Error("forbidden");
  }
  if (payload.purpose !== HOURS_APPROVAL_PURPOSE) throw new Error("forbidden");
  if (payload.activity_hours_id !== activityHoursId) throw new Error("forbidden");
  if (payload.staff_id !== staffId) throw new Error("forbidden");
  // djwt verify rejects an expired exp, and accepts a token that omits exp.
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) throw new Error("forbidden");
}
