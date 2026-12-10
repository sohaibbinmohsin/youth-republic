import { create, getNumericDate, verify } from "https://deno.land/x/djwt@v3.0.2/mod.ts";

export const DRIVE_APPROVAL_PURPOSE = "drive_approval";
const GRANT_TTL_SECONDS = 5 * 60;

export type DriveApprovalDecision = "approved" | "rejected";

export interface DriveApprovalGrantClaims {
  purpose: typeof DRIVE_APPROVAL_PURPOSE;
  opportunityId: string;
  organizationId: string;
  decision: DriveApprovalDecision;
  reviewerStaffId: string;
  rejectionReason: string | null;
}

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

export async function signDriveApprovalGrant(params: {
  opportunityId: string;
  organizationId: string;
  decision: DriveApprovalDecision;
  reviewerStaffId: string;
  rejectionReason?: string | null;
}): Promise<string> {
  return await create({ alg: "HS256", typ: "JWT" }, {
    purpose: DRIVE_APPROVAL_PURPOSE,
    opportunity_id: params.opportunityId,
    organization_id: params.organizationId,
    decision: params.decision,
    reviewer_staff_id: params.reviewerStaffId,
    ...(params.rejectionReason ? { rejection_reason: params.rejectionReason } : {}),
    exp: getNumericDate(GRANT_TTL_SECONDS),
  }, await signingKey(["sign"]));
}

export async function verifyDriveApprovalGrant(
  token: string | null,
  opportunityId: string,
  organizationId: string,
): Promise<DriveApprovalGrantClaims> {
  if (!token) throw new Error("forbidden");
  let payload: Record<string, unknown>;
  try {
    payload = await verify(token, await signingKey(["verify"])) as Record<string, unknown>;
  } catch (err) {
    if (err instanceof Error && err.message === "forbidden") throw err;
    throw new Error("forbidden");
  }
  if (payload.purpose !== DRIVE_APPROVAL_PURPOSE) throw new Error("forbidden");
  if (payload.opportunity_id !== opportunityId) throw new Error("forbidden");
  if (payload.organization_id !== organizationId) throw new Error("forbidden");
  if (payload.decision !== "approved" && payload.decision !== "rejected") {
    throw new Error("forbidden");
  }
  if (typeof payload.reviewer_staff_id !== "string" || payload.reviewer_staff_id.length === 0) {
    throw new Error("forbidden");
  }
  // djwt verify rejects an expired exp, and accepts a token that omits exp.
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    throw new Error("forbidden");
  }

  const rawReason = typeof payload.rejection_reason === "string"
    ? payload.rejection_reason.trim()
    : "";

  return {
    purpose: DRIVE_APPROVAL_PURPOSE,
    opportunityId,
    organizationId,
    decision: payload.decision,
    reviewerStaffId: payload.reviewer_staff_id,
    rejectionReason: rawReason.length > 0 ? rawReason : null,
  };
}
