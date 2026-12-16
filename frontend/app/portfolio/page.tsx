"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { SubmitHoursForm } from "@/components/SubmitHoursForm";
import { Select } from "@/components/Select";
import { RegisterForm } from "@/components/RegisterForm";
import { SensitiveFieldEditor } from "@/components/SensitiveFieldEditor";
import { ProfileFieldEditor } from "@/components/ProfileFieldEditor";
import { InstitutionProfileEditor } from "@/components/InstitutionProfileEditor";
import {
  CITIES,
  FIXED_COUNTRY,
  formatInstitutionDisplay,
  getProvinceForCity,
  isCanonicalCity,
} from "@/lib/formDatasets";
import { EmergencyContactEditor } from "@/components/EmergencyContactEditor";
import { GuardianConsentEditor } from "@/components/GuardianConsentEditor";
import { PortfolioIdentityFields } from "@/components/PortfolioIdentityFields";
import { PortfolioDateOfBirthField } from "@/components/PortfolioDateOfBirthField";
import { OFFICIAL_DOCUMENT_HINT } from "@/components/OfficialDocumentHint";
import { PhotoLightbox, useBodyScrollLock } from "@/components/PhotoLightbox";
import { isMinor } from "@/lib/ageUtils";
import { getAttachment, getIdentityDocumentOnFile, getVolunteerPortfolio, updateProfileField } from "@/lib/edgeFunctions";
import { getOAuthAvatarUrl } from "@/lib/oauthAvatar";
import { PROTOTYPE_SEED_OPPORTUNITIES } from "@/lib/opportunityData";
import { OrgAvatar } from "@/components/OrgAvatar";
import { AvatarUpload } from "@/components/AvatarUpload";
import { SUPPORT_MAILTO } from "@/components/UnverifiedProfileNoticeCard";
import {
  canAcceptApplications,
  computeOpportunityStatus,
  formatInstantPkt,
} from "@/lib/opportunityStatus";
import { isEmailVerified } from "@/lib/emailVerification";
import PortfolioLoading from "./loading";

const GENDER_OPTIONS = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "other", label: "Other" },
  { value: "prefer_not_to_say", label: "Prefer not to say" },
];

interface VolunteerProfile {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  volunteer_code: string;
  dob?: string | null;
  gender?: string | null;
  city: string;
  province?: string | null;
  country?: string | null;
  institution: string;
  institution_branch?: string | null;
  degree_program?: string | null;
  id_doc_type?: string | null;
  id_doc_number?: string | null;
  status: string;
  identity_rejection_reason?: string | null;
  physical_verification_requested?: boolean | null;
  created_at: string;
  emergency_contact?: { name: string; phone: string } | null;
  guardian_name?: string | null;
  guardian_contact?: string | null;
  guardian_consent_at?: string | null;
  is_unregistered?: boolean;
  profile_picture_url?: string | null;
}

interface ApplicationItem {
  id: string;
  opportunityId?: string;
  status: string;
  opportunityName: string;
  orgName: string;
  orgInitials: string;
  orgColor: string;
  orgLogoUrl: string | null;
  type: string;
  location: string | null;
  isOnline?: boolean;
  canResume?: boolean;
}

function isOpportunityAcceptingApplications(opp: any): boolean {
  const status = computeOpportunityStatus({
    statusOverride: opp?.status_override ?? null,
    applicationOpenAt: opp?.application_open_at ?? null,
    applicationDeadline: opp?.application_deadline ?? null,
    activityStartAt: opp?.activity_start_at ?? null,
    activityEndAt: opp?.activity_end_at ?? null,
    deactivatedAt: opp?.deactivated_at ?? null,
  });
  return canAcceptApplications({
    status,
    applicationOpenAt: opp?.application_open_at ?? null,
    applicationDeadline: opp?.application_deadline ?? null,
  });
}

interface ActivitySession {
  id: string;
  date: string;
  hours: number;
  verified: boolean;
  status: string;
  note: string | null;
  photoAttachmentIds: string[];
}

interface ProgrammeItem {
  participationId: string;
  opportunityId?: string;
  opportunityName: string;
  organizationId: string;
  orgName: string;
  orgInitials: string;
  orgColor: string;
  orgLogoUrl: string | null;
  type: string;
  status: string;
  phase: ProgrammePhase;
  startAt: string | null;
  endAt: string | null;
  loggable: boolean;
  role: string;
  dates: string;
  hoursTotal: number;
  hoursVerified: number;
  allVerified: boolean;
  sessions: ActivitySession[];
}

/** "community" -> "Community" for the category tag. */
function categoryLabel(type?: string | null): string {
  if (!type) return "";
  return type.charAt(0).toUpperCase() + type.slice(1);
}

function getOrgInitials(name?: string | null): string {
  if (!name) return "YR";
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function getOrgColor(name?: string | null): string {
  if (!name) return "#8A7A10";
  const n = name.toLowerCase();
  if (n.includes("green") || n.includes("crescent")) return "#0B7A3B";
  if (n.includes("sehat") || n.includes("health") || n.includes("red")) return "#B02A2A";
  if (n.includes("read") || n.includes("education")) return "#6E1560";
  if (n.includes("rizq") || n.includes("food")) return "#8A7A10";
  return "#941A80";
}

function formatDateDisplay(isoString?: string | null): string {
  if (!isoString) return "Mar 2026";
  try {
    const d = new Date(isoString);
    return d.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
  } catch {
    return isoString;
  }
}

/** "6 Dec 2023" — a specific day, the way the admin picked it. */
function formatDay(isoString?: string | null): string {
  if (!isoString) return "";
  try {
    return new Date(isoString).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return isoString;
  }
}

/**
 * Whether the volunteer can log hours for a drive right now: it has started
 * and either has no end date (ongoing) or ended no more than 10 days ago.
 * Mirrors the server check in submit-hours/handler.ts.
 */
const LOG_HOURS_GRACE_MS = 10 * 24 * 60 * 60 * 1000;
function canLogHours(startAt?: string | null, endAt?: string | null): boolean {
  const now = Date.now();
  const started = !startAt || new Date(startAt).getTime() <= now;
  if (!started) return false;
  if (!endAt) return true;
  return now <= new Date(endAt).getTime() + LOG_HOURS_GRACE_MS;
}

type ProgrammePhase = "starting_soon" | "in_progress" | "completed";

const PHASE_META: Record<ProgrammePhase, { label: string; cls: string }> = {
  starting_soon: { label: "Starting soon", cls: "pill--pend" },
  in_progress: { label: "In progress", cls: "pill--prog" },
  completed: { label: "Completed", cls: "pill--done" },
};

/** Where the volunteer's drive sits: hasn't started / running / finished. */
function programmePhase(
  startAt: string | null | undefined,
  endAt: string | null | undefined,
  participationStatus: string,
): ProgrammePhase {
  if (participationStatus === "completed") return "completed";
  const now = Date.now();
  if (endAt && new Date(endAt).getTime() < now) return "completed";
  if (startAt && new Date(startAt).getTime() > now) return "starting_soon";
  return "in_progress";
}

/**
 * Date range for a programme card — always the drive's own dates, matching
 * the admin side. Only if the drive has no start date at all (a truly
 * rolling programme) do we fall back to the date the volunteer was selected.
 *  - start + end -> "{start} — {end}"
 *  - start only  -> "{start} — ongoing"
 */
function programmeDates(
  startAt: string | null | undefined,
  endAt: string | null | undefined,
  selectedAt: string | null | undefined,
): string {
  const startIso = startAt ?? selectedAt;
  if (!startIso) return "Ongoing";
  const startLabel = formatInstantPkt(startIso) || formatDay(startIso);
  if (!endAt) return `${startLabel} — ongoing`;
  const endLabel = formatInstantPkt(endAt) || formatDay(endAt);
  return `${startLabel} — ${endLabel}`;
}

type SessionBucketKey = "verified" | "pending" | "rejected";
const SESSION_BUCKET_LABEL: Record<SessionBucketKey, string> = {
  verified: "Verified",
  pending: "Pending verification",
  rejected: "Not accredited",
};

/** Split a programme's sessions into verified / pending / rejected buckets,
 *  each carrying its own accumulated hours total. */
function groupSessions(sessions: ActivitySession[]) {
  const buckets: Record<SessionBucketKey, { hours: number; items: ActivitySession[] }> = {
    verified: { hours: 0, items: [] },
    pending: { hours: 0, items: [] },
    rejected: { hours: 0, items: [] },
  };
  for (const s of sessions) {
    const key: SessionBucketKey = s.verified || s.status === "verified"
      ? "verified"
      : s.status === "rejected"
      ? "rejected"
      : "pending";
    buckets[key].hours += Number(s.hours) || 0;
    buckets[key].items.push(s);
  }
  return buckets;
}

const oneDecimal = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

function formatYrCode(rawCode?: string | null, userId?: string | null): string {
  if (rawCode && rawCode.startsWith("YR-")) return rawCode;
  const cleanId = (userId || "YR").replace(/[^A-Za-z0-9]/g, "").slice(0, 5).toUpperCase();
  return `YR-${cleanId || "VOL01"}`;
}

function ClaimPhoto({
  attachmentId,
  accessToken,
}: {
  attachmentId: string;
  accessToken: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getAttachment({ attachmentId }, accessToken)
      .then((result) => {
        if (!cancelled) setUrl(result.url);
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [attachmentId, accessToken]);

  if (!url) return null;
  return (
    <>
      <button
        type="button"
        className="session__photo-btn"
        aria-label="View photo from this hours claim"
        onClick={() => setLightboxOpen(true)}
      >
        <img src={url} alt="Photo from this hours claim" className="session__photo" />
      </button>
      <PhotoLightbox
        src={lightboxOpen ? url : null}
        alt="Photo from this hours claim"
        onClose={() => setLightboxOpen(false)}
      />
    </>
  );
}

/** Shimmer rows shown in a tab body while loadAll() is still running. */
function TabSectionSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="pcards animate-pulse" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="pcard"
          style={{ background: "var(--bg)", border: "1px solid var(--line)", padding: "1.25rem", borderRadius: "var(--radius-card)" }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: ".6rem" }}>
              <div style={{ width: 28, height: 28, borderRadius: 6, background: "var(--line)" }} />
              <div style={{ width: 170, height: 18, borderRadius: 4, background: "var(--line)" }} />
            </div>
            <div style={{ width: 82, height: 22, borderRadius: 999, background: "var(--line)" }} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "1rem" }}>
            <div style={{ width: "70%", height: 14, borderRadius: 4, background: "var(--line)" }} />
            <div style={{ width: "60%", height: 14, borderRadius: 4, background: "var(--line)" }} />
            <div style={{ width: "50%", height: 14, borderRadius: 4, background: "var(--line)" }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function PortfolioPage() {
  const [activeTab, setActiveTab] = useState<"impact" | "apps" | "details">("impact");
  const [totalVerifiedHours, setTotalVerifiedHours] = useState<number | null>(null);
  const [volunteer, setVolunteer] = useState<VolunteerProfile | null>(null);
  const [currentChapterName, setCurrentChapterName] = useState<string | null>(null);
  const [currentChapterRole, setCurrentChapterRole] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [programmes, setProgrammes] = useState<ProgrammeItem[]>([]);
  const [completedList, setCompletedList] = useState<Array<{ id: string; name: string }>>([]);
  const [expandedSessions, setExpandedSessions] = useState<Record<string, boolean>>({});
  // Header + stats paint as soon as the profile resolves; the tab bodies
  // (programmes, applications) load a step later. Show a shimmer in the tab
  // until the whole loadAll() pass finishes rather than a bare empty state.
  const [sectionsLoading, setSectionsLoading] = useState(true);
  const [identityOnFile, setIdentityOnFile] = useState<{ filename: string | null } | null>(null);
  const identityRequest = useRef(0);
  const [showLogHoursModal, setShowLogHoursModal] = useState(false);
  useBodyScrollLock(showLogHoursModal);
  const [selectedParticipationForHours, setSelectedParticipationForHours] = useState<string | null>(null);
  // Bumped on every "go to this details field" click so a second click still
  // scrolls when the details tab is already open.
  const [detailsScroll, setDetailsScroll] = useState<{ id: string; nonce: number } | null>(null);
  const [emailVerified, setEmailVerified] = useState(true);

  async function loadAll() {
    const supabase = getBrowserSupabaseClient();
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) return;
    setAccessToken(sessionData.session.access_token);
    setEmailVerified(isEmailVerified(sessionData.session.user));

    const authUserId = sessionData.session.user.id;
    const sessionEmail = sessionData.session.user.email ?? "";
    const sessionMetaName = (sessionData.session.user.user_metadata?.full_name as string) ?? "";
    const oauthAvatar = getOAuthAvatarUrl(sessionData.session.user);

    let volunteerRow: any = null;
    try {
      const query = supabase
        .from("volunteers")
        .select("id, full_name, email, phone, volunteer_code, dob, gender, city, province, country, institution, institution_branch, degree_program, id_doc_type, id_doc_number, status, identity_rejection_reason, physical_verification_requested, created_at, emergency_contact, guardian_name, guardian_contact, guardian_consent_at, profile_picture_url")
        .eq("auth_user_id", authUserId);
      const result = typeof (query as any).maybeSingle === "function"
        ? await (query as any).maybeSingle()
        : await (query as any).single();
      volunteerRow = result?.data ?? null;
    } catch {
      volunteerRow = null;
    }

    async function loadApplications(): Promise<ApplicationItem[]> {
      try {
        const { data: appRows } = await supabase
          .from("applications")
          .select("id, status, opportunity_id, applied_at, opportunities(id, name, type, location, is_online, status_override, application_open_at, application_deadline, activity_start_at, activity_end_at, deactivated_at), organizations(name, brand_color, logo_url)")
          .order("applied_at", { ascending: false });

        const dbApps: ApplicationItem[] = (appRows ?? [])
          .map((r: any): ApplicationItem | null => {
            let opp = r.opportunities ?? {};
            let org = r.organizations ?? {};
            if (!opp.name && r.opportunity_id) {
              const seedOpp =
                PROTOTYPE_SEED_OPPORTUNITIES[r.opportunity_id] ||
                Object.values(PROTOTYPE_SEED_OPPORTUNITIES).find((o) => o.id === r.opportunity_id);
              if (seedOpp) {
                opp = seedOpp;
                org = seedOpp.organizations ?? org;
              }
            }
            // Drop rows whose opportunity can't be resolved (deleted / stale
            // prototype data) — they'd otherwise render as a placeholder
            // "Volunteer Drive" card.
            if (!opp.name) return null;
            return {
              id: r.id,
              opportunityId: r.opportunity_id || opp.id,
              status: r.status ?? "pending_review",
              opportunityName: opp.name,
              orgName: org.name ?? "Youth Republic Partner",
              orgInitials: getOrgInitials(org.name),
              orgColor: org.brand_color ?? getOrgColor(org.name),
              orgLogoUrl: org.logo_url ?? null,
              type: opp.type ?? "community",
              location: opp.location ?? "Pakistan",
              isOnline: Boolean(opp.is_online),
              canResume: isOpportunityAcceptingApplications(opp),
            };
          })
          .filter((a): a is ApplicationItem => a !== null);

        // Merge any drafts from localStorage not yet present in DB. A draft
        // whose opportunity no longer exists (and isn't prototype seed data)
        // is dead — drop it and clear the stale key.
        if (typeof window !== "undefined") {
          try {
            const knownOppIds = new Set(dbApps.map((a) => a.opportunityId).filter(Boolean));
            const staleKeys: string[] = [];
            for (let i = 0; i < localStorage.length; i++) {
              const key = localStorage.key(i);
              if (!key || !key.startsWith("yr_apply_draft_")) continue;
              const [oppId, ...ownerParts] = key.replace("yr_apply_draft_", "").split("_");
              const draftOwnerId = ownerParts.join("_");
              if (draftOwnerId && draftOwnerId !== authUserId) continue;
              if (!oppId || knownOppIds.has(oppId)) continue;
              knownOppIds.add(oppId);

              let seedOpp: any =
                PROTOTYPE_SEED_OPPORTUNITIES[oppId] ||
                Object.values(PROTOTYPE_SEED_OPPORTUNITIES).find((o) => o.id === oppId);
              if (!seedOpp) {
                const { data: liveOpp } = await supabase
                  .from("opportunities")
                  .select("id, name, type, location, is_online, status_override, application_open_at, application_deadline, activity_start_at, activity_end_at, deactivated_at, organizations(name, brand_color, logo_url)")
                  .eq("id", oppId)
                  .maybeSingle();
                if (!liveOpp) {
                  staleKeys.push(key);
                  continue;
                }
                seedOpp = { ...liveOpp, organizations: (liveOpp as any).organizations };
              }

              const oppName = seedOpp?.name;
              if (!oppName) {
                staleKeys.push(key);
                continue;
              }
              const orgName = seedOpp?.organizations?.name ?? "Youth Republic Partner";
              dbApps.unshift({
                id: `local-draft-${oppId}`,
                opportunityId: oppId,
                status: "draft",
                opportunityName: oppName,
                orgName: orgName,
                orgInitials: getOrgInitials(orgName),
                orgColor: seedOpp?.organizations?.brand_color ?? getOrgColor(orgName),
                orgLogoUrl: seedOpp?.organizations?.logo_url ?? null,
                type: seedOpp?.type ?? "community",
                location: seedOpp?.location ?? "Pakistan",
                isOnline: Boolean(seedOpp?.is_online),
                canResume: isOpportunityAcceptingApplications(seedOpp),
              });
            }
            for (const k of staleKeys) localStorage.removeItem(k);
          } catch {
            // ignore localStorage errors
          }
        }

        return dbApps;
      } catch {
        return [];
      }
    }

    if (volunteerRow) {
      const effectiveAvatar = volunteerRow.profile_picture_url || oauthAvatar;
      setVolunteer({
        ...volunteerRow,
        profile_picture_url: effectiveAvatar,
        volunteer_code: formatYrCode(volunteerRow.volunteer_code, authUserId),
      } as VolunteerProfile);

      if (!volunteerRow.profile_picture_url && oauthAvatar) {
        void updateProfileField(
          { fieldName: "profile_picture_url", newValue: oauthAvatar },
          sessionData.session.access_token,
        ).catch(() => {});
      }

      // Don't block the rest of the portfolio on this read. A later loadAll
      // bumps the request id so a slow response cannot overwrite a newer one.
      const requestId = ++identityRequest.current;
      void getIdentityDocumentOnFile(sessionData.session.access_token)
        .then((identityDocument) => {
          if (identityRequest.current !== requestId) return;
          setIdentityOnFile(
            identityDocument.onFile ? { filename: identityDocument.filename } : null,
          );
        })
        .catch(() => {
          if (identityRequest.current !== requestId) return;
          setIdentityOnFile(null);
        });

      try {
        const { data: chapterLink } = await supabase
          .from("volunteer_chapter_link")
          .select("chapters(name)")
          .eq("volunteer_id", volunteerRow.id)
          .order("linked_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        const chName = (chapterLink as unknown as { chapters: { name: string } } | null)?.chapters?.name ?? null;
        if (chName) {
          setCurrentChapterName(chName);
        }
      } catch {
        // ignore
      }

      try {
        const { data: teamMember } = await supabase
          .from("chapter_team_members")
          .select("designation, chapters(name)")
          .eq("volunteer_code", volunteerRow.volunteer_code)
          .eq("status", "active")
          .limit(1)
          .maybeSingle();

        if (teamMember) {
          const chName = (teamMember as any).chapters?.name ?? null;
          const desig = (teamMember as any).designation ?? null;
          if (chName) setCurrentChapterName(chName);
          if (desig) setCurrentChapterRole(desig);
        }
      } catch {
        // ignore
      }

      try {
        const { data: totalHours } = await supabase.rpc("volunteer_total_verified_hours", {
          p_volunteer_id: volunteerRow.id,
        });
        setTotalVerifiedHours(totalHours ?? 0);
      } catch {
        setTotalVerifiedHours(0);
      }

      setApplications(await loadApplications());

      // Load Completed Participations
      try {
        const { data: compRows } = await supabase
          .from("participation")
          .select("id, opportunities(name)")
          .eq("status", "completed");
        const list = (compRows ?? []).map((c: any) => ({
          id: c.id,
          name: c.opportunities?.name ?? "Completed Initiative",
        }));
        setCompletedList(list);
      } catch {
        setCompletedList([]);
      }

      // Load Participations & Activity Hours
      let partRows: any[] = [];
      let hourRows: any[] = [];
      try {
        const { data } = await supabase
          .from("participation")
          .select("id, status, created_at, organization_id, opportunities(id, name, type, activity_start_at, activity_end_at), organizations(name, brand_color, logo_url)")
          .eq("volunteer_id", volunteerRow.id);
        partRows = data ?? [];
      } catch {
        partRows = [];
      }

      try {
        const { data } = await supabase
          .from("activity_hours")
          .select("id, participation_id, role, activity_date, hours_submitted, hours_verified, verification_status, note, organization_id, opportunities(id, name, type, activity_start_at, activity_end_at), organizations(name, brand_color, logo_url)")
          .eq("volunteer_id", volunteerRow.id)
          .order("activity_date", { ascending: false });
        hourRows = data ?? [];
      } catch {
        hourRows = [];
      }

      const photosByHour = new Map<string, string[]>();
      try {
        const portfolio = await getVolunteerPortfolio(sessionData.session.access_token);
        for (const programme of portfolio.programmes ?? []) {
          for (const session of programme.sessions ?? []) {
            if (session.photoAttachmentIds?.length) {
              photosByHour.set(session.id, session.photoAttachmentIds);
            }
          }
        }
      } catch {
        // The hours list still renders when the photo lookup fails.
      }

      const programmeMap = new Map<string, ProgrammeItem>();

      partRows.forEach((p: any) => {
        const opp = p.opportunities ?? {};
        const org = p.organizations ?? {};
        const key = p.id;
        programmeMap.set(key, {
          participationId: p.id,
          opportunityId: opp.id,
          opportunityName: opp.name ?? "Volunteer Initiative",
          organizationId: p.organization_id,
          orgName: org.name ?? "Youth Republic",
          orgInitials: getOrgInitials(org.name),
          orgColor: org.brand_color ?? getOrgColor(org.name),
          orgLogoUrl: org.logo_url ?? null,
          type: opp.type ?? "community",
          status: p.status ?? "in_progress",
          phase: programmePhase(opp.activity_start_at, opp.activity_end_at, p.status ?? ""),
          startAt: opp.activity_start_at ?? null,
          endAt: opp.activity_end_at ?? null,
          loggable: canLogHours(opp.activity_start_at, opp.activity_end_at),
          role: "Volunteer",
          dates: programmeDates(opp.activity_start_at, opp.activity_end_at, p.created_at),
          hoursTotal: 0,
          hoursVerified: 0,
          allVerified: false,
          sessions: [],
        });
      });

      hourRows.forEach((h: any) => {
        const opp = h.opportunities ?? {};
        const org = h.organizations ?? {};
        const key = h.participation_id || (opp.name ? `opp-${opp.name}` : h.id);
        let prg = programmeMap.get(key);
        if (!prg) {
          prg = {
            participationId: key,
            opportunityId: opp.id,
            opportunityName: opp.name ?? "Volunteer Activity",
            organizationId: h.organization_id,
            orgName: org.name ?? "Youth Republic",
            orgInitials: getOrgInitials(org.name),
            orgColor: org.brand_color ?? getOrgColor(org.name),
            orgLogoUrl: org.logo_url ?? null,
            type: opp.type ?? "community",
            status: "in_progress",
            phase: programmePhase(opp.activity_start_at, opp.activity_end_at, ""),
            startAt: opp.activity_start_at ?? null,
            endAt: opp.activity_end_at ?? null,
            loggable: canLogHours(opp.activity_start_at, opp.activity_end_at),
            role: h.role ?? "Volunteer",
            dates: programmeDates(opp.activity_start_at, opp.activity_end_at, h.activity_date),
            hoursTotal: 0,
            hoursVerified: 0,
            allVerified: false,
            sessions: [],
          };
          programmeMap.set(key, prg);
        }

        const hrs = Number(h.hours_verified ?? h.hours_submitted ?? 0);
        const isVer = h.verification_status === "verified";
        prg.sessions.push({
          id: h.id,
          date: h.activity_date,
          hours: hrs,
          verified: isVer,
          status: h.verification_status,
          note: h.note ?? null,
          photoAttachmentIds: photosByHour.get(h.id) ?? [],
        });
        prg.hoursTotal += Number(h.hours_submitted || 0);
        if (isVer) prg.hoursVerified += Number(h.hours_verified || 0);
        if (h.role) prg.role = h.role;
        prg.allVerified = prg.sessions.length > 0 && prg.sessions.every((s) => s.verified);
      });

      setProgrammes(Array.from(programmeMap.values()));
    } else {
      // Unregistered Volunteer (skipped Step 2 or newly created account)
      const effectiveName = sessionMetaName || (sessionEmail ? sessionEmail.split("@")[0] : "Volunteer");
      setVolunteer({
        id: authUserId,
        full_name: effectiveName,
        email: sessionEmail,
        phone: "",
        volunteer_code: formatYrCode(null, authUserId),
        city: "Pakistan",
        institution: "Youth Republic",
        status: "pending_verification",
        created_at: sessionData.session.user.created_at || new Date().toISOString(),
        profile_picture_url: oauthAvatar,
        is_unregistered: true,
      });
      setTotalVerifiedHours(0);
      setProgrammes([]);
      setCompletedList([]);

      // Unregistered volunteers can still have drafts
      setApplications(await loadApplications());
      identityRequest.current += 1;
      setIdentityOnFile(null);
    }
  }

  useEffect(() => {
    if (typeof window !== "undefined") {
      const tab = new URLSearchParams(window.location.search).get("tab");
      if (tab === "details" || tab === "apps" || tab === "impact") {
        setActiveTab(tab);
      }
    }
    loadAll().finally(() => setSectionsLoading(false));
  }, []);

  useEffect(() => {
    if (activeTab !== "details" || !detailsScroll) return;
    const el = document.getElementById(detailsScroll.id);
    if (!el) return;
    if (typeof el.scrollIntoView === "function") {
      try {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      } catch {
        // jsdom does not implement scroll options.
      }
    }
    const focusTarget = el.querySelector<HTMLElement>("input:not([type='hidden']), textarea, select");
    if (!focusTarget) return;
    try {
      focusTarget.focus({ preventScroll: true });
    } catch {
      focusTarget.focus();
    }
  }, [activeTab, detailsScroll]);

  if (totalVerifiedHours === null || volunteer === null || !accessToken) {
    return <PortfolioLoading />;
  }

  const isVerified = volunteer.status === "active" || (!volunteer.is_unregistered && volunteer.status === "verified");
  // Rejected is not verified. Only `active` (and the legacy client value
  // `verified`) counts as an identity that has been accepted.
  const isRejected = !volunteer.is_unregistered && volunteer.status === "rejected";
  const isPending = !isVerified || volunteer.is_unregistered;
  const rejectionReason = volunteer.identity_rejection_reason?.trim() ?? "";

  // Only drives that are under way (or ended within the last 10 days) and
  // resolve to a real opportunity can take a new hours entry.
  const loggableProgrammes = programmes.filter((p) => p.loggable && p.opportunityId);

  function toggleSessions(partId: string) {
    setExpandedSessions((prev) => ({ ...prev, [partId]: !prev[partId] }));
  }

  return (
    <div className="w-full space-y-6 font-['Jost']">
      {/* Header Profile Identity */}
      <div className="pf-id">
        <AvatarUpload
          profilePictureUrl={volunteer.profile_picture_url}
          fullName={volunteer.full_name}
          accessToken={accessToken}
          onSuccess={(url) => setVolunteer((prev) => (prev ? { ...prev, profile_picture_url: url } : null))}
          onAvatarChange={(url) => setVolunteer((prev) => (prev ? { ...prev, profile_picture_url: url } : null))}
        />
        <div className="pf-id__who">
          <h1>
            <span>{volunteer.full_name}</span>
            {isVerified ? (
              <span className="pill pill--pos">Verified</span>
            ) : isRejected ? (
              <span className="pill pill--neg">ID rejected</span>
            ) : (
              <span className="pill pill--pend">Verification pending</span>
            )}
          </h1>
          <div className="sub">
            {[
              volunteer.volunteer_code,
              volunteer.city,
              formatInstitutionDisplay(volunteer.institution, volunteer.institution_branch),
              currentChapterRole || (currentChapterName ? `Chapter: ${currentChapterName}` : null),
              volunteer.created_at ? `Member since ${formatDateDisplay(volunteer.created_at)}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
      </div>

      {isRejected && (
        <div
          role="alert"
          style={{
            background: "var(--st-neg-bg, #FEF2F2)",
            color: "var(--st-neg-fg, #991B1B)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-card)",
            padding: "1rem 1.15rem",
          }}
        >
          <p style={{ margin: "0 0 .35rem", fontWeight: 600 }}>Your identity document was rejected.</p>
          <p style={{ margin: "0 0 .35rem" }}>
            {rejectionReason
              ? `Reason: ${rejectionReason}`
              : "The reviewer could not accept the document you submitted."}
          </p>
          <p style={{ margin: "0 0 .75rem" }}>
            Upload a new identity document and it will be submitted for verification.
          </p>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={() => {
              setActiveTab("details");
              setDetailsScroll((current) => ({
                id: "portfolio-identity-document",
                nonce: (current?.nonce ?? 0) + 1,
              }));
            }}
          >
            Upload a new document
          </button>
        </div>
      )}

      {/* 3 Stat Tiles */}
      <div className="tiles">
        <div className="tile">
          <div className="n">{totalVerifiedHours}</div>
          <div className="l">Verified hours</div>
        </div>
        <div className="tile">
          <div className="n">{applications.length}</div>
          <div className="l">Active applications</div>
        </div>
        <div className="tile">
          <div className="n">{completedList.length}</div>
          <div className="l">Completed programmes</div>
        </div>
      </div>

      {/* Tab Bar */}
      <div className="pf-tabs" aria-label="Portfolio sections">
        <button
          type="button"
          aria-current={activeTab === "impact" ? "page" : undefined}
          onClick={() => setActiveTab("impact")}
        >
          Impact
        </button>
        <button
          type="button"
          aria-current={activeTab === "apps" ? "page" : undefined}
          onClick={() => setActiveTab("apps")}
        >
          Applications
          {applications.length > 0 && (
            <span className="pf-tab-count" aria-hidden="true">{applications.length}</span>
          )}
        </button>
        <button
          type="button"
          aria-current={activeTab === "details" ? "page" : undefined}
          onClick={() => setActiveTab("details")}
        >
          Details
          {isRejected ? (
            <span className="pill pill--neg" style={{ marginLeft: ".5rem", fontSize: ".7rem", padding: ".15rem .45rem" }}>
              Rejected
            </span>
          ) : isPending ? (
            <span className="pill pill--pend" style={{ marginLeft: ".5rem", fontSize: ".7rem", padding: ".15rem .45rem" }}>
              Pending
            </span>
          ) : null}
        </button>
      </div>

      {/* TAB 1: IMPACT */}
      {activeTab === "impact" && (
        <div className="pf-tabpanel">
          {programmes.length > 0 && (
            <>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "1rem",
                  marginBottom: "1rem",
                  flexWrap: "wrap",
                }}
              >
                <p style={{ margin: 0, fontSize: ".9rem", color: "var(--ink-2)" }}>
                  Every programme you&apos;ve joined, with sessions, hours and status.
                </p>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  style={{ marginLeft: "auto", flexShrink: 0 }}
                  disabled={!isVerified || loggableProgrammes.length === 0}
                  title={
                    !isVerified
                      ? "Verify your profile before logging volunteer hours."
                      : loggableProgrammes.length === 0
                      ? "You can log hours once a drive is under way, up to 10 days after it ends."
                      : undefined
                  }
                  onClick={() => {
                    if (!isVerified || loggableProgrammes.length === 0) return;
                    setSelectedParticipationForHours(loggableProgrammes[0].participationId);
                    setShowLogHoursModal(true);
                  }}
                >
                  Log hours
                </button>
              </div>
              {!isVerified && (
                <div
                  role="status"
                  className={`verification-notice-card verification-notice-card--inline ${isRejected ? "verification-notice-card--rejected" : ""}`}
                  style={{ marginBottom: "1rem" }}
                >
                  <p className="verification-notice-card__msg">
                    <strong>Profile verification required to log hours.</strong>{" "}
                    <span className="verification-notice-card__detail">
                      You can log volunteer hours once your identity has been verified.
                    </span>
                  </p>
                  <p className="verification-notice-card__support">
                    <button
                      type="button"
                      onClick={() => setActiveTab("details")}
                      style={{
                        background: "none",
                        border: 0,
                        padding: 0,
                        color: "var(--blue)",
                        fontWeight: 600,
                        textDecoration: "underline",
                        cursor: "pointer",
                        font: "inherit",
                      }}
                    >
                      Go to Details
                    </button>{" "}
                    to check your verification status, or reach out to{" "}
                    <a href={SUPPORT_MAILTO}>support</a> if you&rsquo;re facing difficulty.
                  </p>
                </div>
              )}
            </>
          )}

          {sectionsLoading ? (
            <TabSectionSkeleton rows={2} />
          ) : programmes.length === 0 ? (
            /* Plain screen unboxed empty state matching opportunities style */
            <div
              style={{
                width: "100%",
                padding: "3.5rem 1rem",
                border: "none",
                background: "transparent",
                textAlign: "center",
              }}
            >
              <div style={{ maxWidth: "480px", margin: "0 auto" }}>
                <div
                  style={{
                    width: "56px",
                    height: "56px",
                    borderRadius: "999px",
                    background: "rgba(148,26,128,0.06)",
                    color: "var(--blue)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    marginBottom: "1.25rem",
                  }}
                >
                  <svg width="28" height="28" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                  </svg>
                </div>
                <h3
                  style={{
                    fontFamily: "'Oswald', sans-serif",
                    fontSize: "1.6rem",
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: ".02em",
                    color: "var(--ink)",
                    marginBottom: ".6rem",
                  }}
                >
                  No Programmes Yet
                </h3>
                <p
                  style={{
                    fontSize: ".95rem",
                    color: "var(--ink-2)",
                    lineHeight: 1.6,
                    marginBottom: "1.75rem",
                  }}
                >
                  You haven't joined any volunteer programmes yet. Explore active drives on the noticeboard to get started.
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: ".5rem" }}>
                  <Link href="/" className="btn btn--primary">
                    Explore opportunities
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            <div className="pcards">
              {programmes.map((p) => {
                const isExpanded = expandedSessions[p.participationId] ?? false;
                const buckets = groupSessions(p.sessions);
                const shownBuckets = (["verified", "pending", "rejected"] as SessionBucketKey[])
                  .filter((k) => buckets[k].items.length > 0);
                return (
                  <div key={p.participationId} className="pcard">
                    <div className="pcard__top">
                      <div className="pcard__id">
                        <OrgAvatar name={p.orgName} logoUrl={p.orgLogoUrl} color={p.orgColor} size="md" />
                        <div>
                          <div className="pcard__name">{p.opportunityName}</div>
                          <div className="pcard__org">
                            <span>{p.orgName} · </span>
                            <span className={`ttag type-${p.type}`}>{categoryLabel(p.type)}</span>
                          </div>
                        </div>
                      </div>
                      <span className={`pill ${PHASE_META[p.phase].cls}`}>
                        {PHASE_META[p.phase].label}
                      </span>
                    </div>

                    <dl className="pcard__facts">
                      <div>
                        <dt>Dates</dt>
                        <dd>{p.dates}</dd>
                      </div>
                      <div>
                        <dt>Role</dt>
                        <dd>{p.role}</dd>
                      </div>
                      <div>
                        <dt>Hours</dt>
                        <dd>
                          {shownBuckets.length === 0 ? (
                            <span className="hrs-cell"><strong>0.0 h</strong></span>
                          ) : (
                            <span className="hrs-stack">
                              {shownBuckets.map((k) => (
                                <span key={k} className={`hrs-cell hrs-cell--${k}`}>
                                  <strong>{oneDecimal(buckets[k].hours)} h</strong>
                                  <span className="hrs-cell__tag">{SESSION_BUCKET_LABEL[k].toLowerCase()}</span>
                                  {k === "verified" ? (
                                    <span className="hrs-verified" title="Hours verified">
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <circle cx="12" cy="12" r="9"></circle>
                                        <path d="m8.5 12 2.5 2.5 4.5-5.5"></path>
                                      </svg>
                                    </span>
                                  ) : k === "pending" ? (
                                    <span className="hrs-pending" title="Hours pending verification">
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <circle cx="12" cy="12" r="9"></circle>
                                        <path d="M12 7v5l3 2"></path>
                                      </svg>
                                    </span>
                                  ) : null}
                                </span>
                              ))}
                            </span>
                          )}
                        </dd>
                      </div>
                    </dl>

                    {p.sessions.length > 0 && (
                      <>
                        <button
                          type="button"
                          className="pcard__toggle"
                          aria-expanded={isExpanded}
                          onClick={() => toggleSessions(p.participationId)}
                        >
                          {p.sessions.length} session{p.sessions.length === 1 ? "" : "s"}{" "}
                          <svg className="chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="m6 9 6 6 6-6"></path>
                          </svg>
                        </button>
                        {isExpanded && (
                          <ul className="sessions">
                            {p.sessions.map((s) => {
                              const isVerified = s.verified || s.status === "verified";
                              const isRejected = s.status === "rejected";
                              return (
                                <li key={s.id}>
                                  <div className="session__date">
                                    {formatDay(s.date)} · {oneDecimal(Number(s.hours) || 0)} h
                                    {isVerified ? (
                                      <span className="hrs-verified" title="Verified">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                          <circle cx="12" cy="12" r="9" />
                                          <path d="m8.5 12 2.5 2.5 4.5-5.5" />
                                        </svg>
                                      </span>
                                    ) : isRejected ? (
                                      <span className="hrs-rejected" title="Not accredited">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                          <circle cx="12" cy="12" r="9" />
                                          <path d="m15 9-6 6M9 9l6 6" />
                                        </svg>
                                      </span>
                                    ) : (
                                      <span className="hrs-pending" title="Pending verification">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                          <circle cx="12" cy="12" r="9" />
                                          <path d="M12 7v5l3 2" />
                                        </svg>
                                      </span>
                                    )}
                                  </div>
                                  {s.note && <div className="session__note">{s.note}</div>}
                                  {s.photoAttachmentIds.length > 0 && (
                                    <div className="session__photos">
                                      {s.photoAttachmentIds.map((attachmentId) => (
                                        <ClaimPhoto
                                          key={attachmentId}
                                          attachmentId={attachmentId}
                                          accessToken={accessToken}
                                        />
                                      ))}
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Completed programmes section if present */}
          {completedList.length > 0 && (
            <div className="mt-8 pt-6 border-t border-[var(--line)] space-y-3">
              <h3 className="display text-lg text-[var(--ink)]">Completed Programmes ({completedList.length})</h3>
              <div className="list">
                {completedList.map((comp) => (
                  <div key={comp.id} className="rowcard">
                    <span className="font-semibold text-sm">{comp.name}</span>
                    <span className="pill pill--done">Completed</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: APPLICATIONS */}
      {activeTab === "apps" && (
        <div className="pf-tabpanel">
          {sectionsLoading ? (
            <TabSectionSkeleton rows={3} />
          ) : applications.length === 0 ? (
            /* Plain screen unboxed empty state matching opportunities style */
            <div
              style={{
                width: "100%",
                padding: "3.5rem 1rem",
                border: "none",
                background: "transparent",
                textAlign: "center",
              }}
            >
              <div style={{ maxWidth: "480px", margin: "0 auto" }}>
                <div
                  style={{
                    width: "56px",
                    height: "56px",
                    borderRadius: "999px",
                    background: "rgba(148,26,128,0.06)",
                    color: "var(--blue)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    marginBottom: "1.25rem",
                  }}
                >
                  <svg width="28" height="28" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
                <h3
                  style={{
                    fontFamily: "'Oswald', sans-serif",
                    fontSize: "1.6rem",
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: ".02em",
                    color: "var(--ink)",
                    marginBottom: ".6rem",
                  }}
                >
                  No Applications Yet
                </h3>
                <p
                  style={{
                    fontSize: ".95rem",
                    color: "var(--ink-2)",
                    lineHeight: 1.6,
                    marginBottom: "1.75rem",
                  }}
                >
                  You haven't submitted any applications yet. Browse open opportunities to apply with your volunteer profile.
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: ".5rem" }}>
                  <Link href="/" className="btn btn--primary">
                    Explore opportunities
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            <div className="list">
              {applications.map((app) => {
                const statusPillClass =
                  app.status === "draft"
                    ? "pill--neu"
                    : app.status === "selected" || app.status === "approved"
                    ? "pill--pos"
                    : app.status === "pending_review" || app.status === "under_review" || app.status === "submitted" || app.status === "waitlisted"
                    ? "pill--pend"
                    : "pill--neg";

                const displayStatus =
                  app.status === "draft"
                    ? "Draft"
                    : app.status === "pending_review" || app.status === "under_review" || app.status === "submitted"
                    ? "Pending review"
                    : app.status === "selected"
                    ? "Selected"
                    : app.status === "rejected"
                    ? "Not selected"
                    : app.status.charAt(0).toUpperCase() + app.status.slice(1);

                return (
                  <div key={app.id} className="rowcard">
                    <div className="pcard__id">
                      <OrgAvatar name={app.orgName} logoUrl={app.orgLogoUrl} color={app.orgColor} size="md" />
                      <div>
                        <div className="pcard__name">{app.opportunityName}</div>
                        <div className="pcard__org">
                          {app.orgName} · <span className={`ttag type-${app.type}`}>{categoryLabel(app.type)}</span>
                          {app.isOnline ? " · Online" : app.location ? ` · ${app.location}` : ""}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <span className={`pill ${statusPillClass}`}>{displayStatus}</span>
                      {app.status === "draft" && app.opportunityId && (
                        app.canResume !== false ? (
                          <Link
                            href={`/apply/${app.opportunityId}`}
                            className="btn btn--primary btn--sm"
                          >
                            Resume
                          </Link>
                        ) : (
                          <span className="pill pill--neg">Applications closed</span>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PORTFOLIO DETAILS */}
      {activeTab === "details" && (
        <div className="pf-panel">
          {volunteer.is_unregistered ? (
            /* If user has not provided details yet: Show Step 2 details form directly on plain screen taking full available width */
            <div className="w-full">
              <RegisterForm
                accessToken={accessToken}
                email={volunteer.email}
                emailVerified={emailVerified}
                initialFullName={volunteer.full_name !== "Volunteer" ? volunteer.full_name : ""}
                initialPhone={volunteer.phone}
                initialCity={volunteer.city !== "Pakistan" ? volunteer.city : ""}
                initialInstitution={volunteer.institution !== "Youth Republic" ? volunteer.institution : ""}
                showCnicUpload={true}
                onSuccess={() => {
                  loadAll();
                  setActiveTab("impact");
                }}
              />
            </div>
          ) : (
            /* If user has provided details: Show account details directly on plain screen taking full available width */
            <div className="w-full space-y-4">
              <div className="field">
                <div className="flex items-center justify-between mb-1">
                  <label className="mb-0">Full name</label>
                  <span className={`pill ${isVerified ? "pill--pos" : "pill--pend"} text-[0.7rem] py-0.5 px-2`}>
                    {isVerified ? "Verified" : "Unverified"}
                  </span>
                </div>
                <input type="text" readOnly value={volunteer.full_name} className="bg-gray-50 cursor-not-allowed" />
                <p className="hint">Name is bound to your Volunteer ID and verified documents.</p>
              </div>

              <div className="field">
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="portfolio-email" className="mb-0">Email address</label>
                  <span className={`pill ${emailVerified ? "pill--pos" : "pill--pend"} text-[0.7rem] py-0.5 px-2`}>
                    {emailVerified ? "Verified" : "Unverified"}
                  </span>
                </div>
                <input id="portfolio-email" type="email" readOnly value={volunteer.email ?? ""} className="bg-gray-50 cursor-not-allowed" />
              </div>

              <div className="grid-2 portfolio-pair">
                <SensitiveFieldEditor
                  fieldName="phone"
                  fieldLabel="Phone number"
                  currentValue={volunteer.phone}
                  accessToken={accessToken}
                  required
                  onUpdated={(newValue) => setVolunteer((v) => (v ? { ...v, phone: String(newValue) } : v))}
                />

                <PortfolioDateOfBirthField
                  currentValue={volunteer.dob ?? ""}
                  accessToken={accessToken}
                  verified={isVerified}
                  onUpdated={(newValue) => setVolunteer((v) => (v ? { ...v, dob: newValue } : v))}
                />
              </div>

              <ProfileFieldEditor
                fieldName="gender"
                fieldLabel="Gender"
                currentValue={volunteer.gender ?? ""}
                accessToken={accessToken}
                options={GENDER_OPTIONS}
                required
                placeholder="Select gender…"
                onUpdated={(newValue) => setVolunteer((v) => (v ? { ...v, gender: String(newValue) } : v))}
              />

              <PortfolioIdentityFields
                idDocType={volunteer.id_doc_type}
                idDocNumber={volunteer.id_doc_number ?? ""}
                accessToken={accessToken}
                identityVerified={isVerified}
                numberHint={isVerified ? undefined : OFFICIAL_DOCUMENT_HINT}
                onIdNumberUpdated={(newValue) =>
                  setVolunteer((v) => (v ? { ...v, id_doc_number: newValue } : v))
                }
                ownerId={volunteer.id}
                documentOnFile={identityOnFile}
                verificationStatus={volunteer.status}
                rejectionReason={volunteer.identity_rejection_reason}
                physicalVerificationRequested={Boolean(volunteer.physical_verification_requested)}
                onPhysicalVerificationChanged={(checked) =>
                  setVolunteer((v) => (v ? { ...v, physical_verification_requested: checked } : v))
                }
                onUploaded={() => loadAll()}
              />

              <ProfileFieldEditor
                fieldName="city"
                fieldLabel="City"
                currentValue={volunteer.city}
                accessToken={accessToken}
                dataset={CITIES}
                strict
                required
                placeholder="Search and select city…"
                hint={
                  volunteer.city && !isCanonicalCity(volunteer.city)
                    ? "Select a verified Pakistani city from the list when updating."
                    : undefined
                }
                onUpdated={(newValue, res) =>
                  setVolunteer((v) =>
                    v
                      ? {
                          ...v,
                          city: res?.city ?? String(newValue),
                          province: res?.province ?? (getProvinceForCity(newValue) || v.province),
                          country: res?.country ?? FIXED_COUNTRY,
                        }
                      : v,
                  )
                }
              />

              <div className="grid-2 portfolio-pair">
                <div className="field">
                  <label htmlFor="portfolio-province">Province</label>
                  <input
                    id="portfolio-province"
                    type="text"
                    readOnly
                    value={volunteer.province || getProvinceForCity(volunteer.city)}
                    placeholder="Auto-filled from city"
                    className="input-readonly"
                  />
                </div>
                <div className="field">
                  <label htmlFor="portfolio-country">Country</label>
                  <input
                    id="portfolio-country"
                    type="text"
                    readOnly
                    value={FIXED_COUNTRY}
                    className="input-readonly"
                  />
                </div>
              </div>

              <InstitutionProfileEditor
                currentInstitution={volunteer.institution}
                currentBranch={volunteer.institution_branch ?? ""}
                accessToken={accessToken}
                onUpdated={({ institution, institutionBranch }) =>
                  setVolunteer((v) =>
                    v
                      ? {
                          ...v,
                          institution,
                          institution_branch: institutionBranch,
                        }
                      : v,
                  )
                }
              />

              <ProfileFieldEditor
                fieldName="degree_program"
                fieldLabel="Degree program"
                currentValue={volunteer.degree_program ?? ""}
                accessToken={accessToken}
                required
                placeholder="e.g. O-Levels, A-Levels, FSc, BS Computer Science"
                onUpdated={(newValue) => setVolunteer((v) => (v ? { ...v, degree_program: String(newValue) } : v))}
              />

              <EmergencyContactEditor
                currentValue={volunteer.emergency_contact ?? null}
                accessToken={accessToken}
                onUpdated={(newValue) => setVolunteer((v) => (v ? { ...v, emergency_contact: newValue } : v))}
              />

              {volunteer.dob && isMinor(volunteer.dob) && (
                <GuardianConsentEditor
                  currentValue={{
                    guardianName: volunteer.guardian_name ?? "",
                    guardianContact: volunteer.guardian_contact ?? "",
                    guardianConsent: Boolean(volunteer.guardian_consent_at),
                  }}
                  accessToken={accessToken}
                  onUpdated={(next) =>
                    setVolunteer((v) =>
                      v
                        ? {
                            ...v,
                            guardian_name: next.guardianName,
                            guardian_contact: next.guardianContact,
                            guardian_consent_at: v.guardian_consent_at ?? new Date().toISOString(),
                          }
                        : v,
                    )
                  }
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* Log Hours Modal */}
      {showLogHoursModal && (
        <div className="modal-scrim open" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="modal__head">
              <span>Log Volunteer Hours</span>
              <button
                type="button"
                className="modal__close"
                aria-label="Close"
                onClick={() => setShowLogHoursModal(false)}
              >
                ✕
              </button>
            </div>
            <div className="modal__body">
              {!isVerified ? (
                <p className="text-sm text-[var(--ink-2)]">
                  Your profile must be verified before you can log volunteer hours. Check your verification status on the Details tab, or contact{" "}
                  <a href={SUPPORT_MAILTO} style={{ color: "var(--blue)", textDecoration: "underline" }}>support</a>.
                </p>
              ) : loggableProgrammes.length === 0 ? (
                <p className="text-sm text-[var(--ink-2)]">
                  None of your drives are open for logging hours right now. You can log hours once a drive
                  is under way, and for up to 10 days after it ends.
                </p>
              ) : (
                <div className="space-y-4 log-hours__modal-content">
                  <div className="field">
                    <label htmlFor="log-hours-drive">Programme</label>
                    <Select
                      id="log-hours-drive"
                      aria-label="Select drive"
                      value={selectedParticipationForHours ?? loggableProgrammes[0].participationId}
                      onChange={setSelectedParticipationForHours}
                      options={loggableProgrammes.map((prg) => ({
                        value: prg.participationId,
                        label: `${prg.opportunityName} (${prg.orgName})`,
                      }))}
                    />
                  </div>

                  {(() => {
                    const sel = loggableProgrammes.find(
                      (prg) => prg.participationId === (selectedParticipationForHours ?? loggableProgrammes[0].participationId),
                    ) ?? loggableProgrammes[0];
                    if (!sel || !sel.opportunityId) return null;
                    return (
                      <SubmitHoursForm
                        key={sel.participationId}
                        participationId={sel.participationId}
                        opportunityId={sel.opportunityId}
                        organizationId={sel.organizationId}
                        accessToken={accessToken}
                        driveStartAt={sel.startAt}
                        onSubmitted={() => {
                          setShowLogHoursModal(false);
                          loadAll();
                        }}
                      />
                    );
                  })()}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
