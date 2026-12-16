export interface OpportunityStatusInputs {
  statusOverride: string | null;
  applicationOpenAt: string | null;
  applicationDeadline: string | null;
  activityStartAt: string | null;
  activityEndAt: string | null;
  deactivatedAt: string | null;
}

// True once the current instant is strictly after the stored deadline.
// Matches opportunity_status(): now() > application_deadline. The deadline
// instant itself is still open. Keep this in lockstep with the frontend
// copy in frontend/lib/opportunityStatus.ts.
export function isApplicationDeadlinePassed(
  deadline: string | null | undefined,
  now = Date.now(),
): boolean {
  if (!deadline) return false;
  const deadlineMs = new Date(deadline).getTime();
  if (Number.isNaN(deadlineMs)) return false;
  return now > deadlineMs;
}

// True while the current instant is strictly before applications open.
// Matches opportunity_status(): now() < application_open_at. The open
// instant itself already accepts applications.
export function isBeforeApplicationOpen(
  openAt: string | null | undefined,
  now = Date.now(),
): boolean {
  if (!openAt) return false;
  const openMs = new Date(openAt).getTime();
  if (Number.isNaN(openMs)) return false;
  return now < openMs;
}

// Server and public site share this rule. A manual status of "open" still
// cannot accept an application before application_open_at. in_progress
// accepts until the deadline instant unless the caller requires a deadline
// to be set (the noticeboard card does).
export function canAcceptApplications(args: {
  status: string;
  applicationOpenAt?: string | null;
  applicationDeadline?: string | null;
  inProgressRequiresDeadline?: boolean;
  now?: number;
}): boolean {
  const now = args.now ?? Date.now();
  if (isBeforeApplicationOpen(args.applicationOpenAt, now)) return false;
  if (isApplicationDeadlinePassed(args.applicationDeadline, now)) return false;
  if (args.status === "open") return true;
  if (args.status !== "in_progress") return false;
  if (args.inProgressRequiresDeadline && !args.applicationDeadline) return false;
  return true;
}

// Ports opportunity_status() from 0003_opportunities.sql / 0041_opportunity_status_open_override_schedule.sql
export function computeOpportunityStatus(o: OpportunityStatusInputs): string {
  if (o.statusOverride && o.statusOverride !== "open") return o.statusOverride;
  const now = Date.now();
  if (o.deactivatedAt) return "closed";
  if (isBeforeApplicationOpen(o.applicationOpenAt, now)) return "coming_soon";
  if (o.activityStartAt && now >= new Date(o.activityStartAt).getTime() &&
      (!o.activityEndAt || now <= new Date(o.activityEndAt).getTime())) return "in_progress";
  if (o.activityEndAt && now > new Date(o.activityEndAt).getTime()) return "completed";
  if (isApplicationDeadlinePassed(o.applicationDeadline, now)) return "closed";
  return "open";
}

export function getOpportunityTier(
  opp: { computedStatus: string; applicationDeadline?: string | null },
  now = Date.now(),
): number {
  // Tier 0: Pending approval drives appear first, even before open drives
  if (opp.computedStatus === "pending_approval") {
    return 0;
  }

  const isDeadlinePassed = isApplicationDeadlinePassed(opp.applicationDeadline, now);
  const isAcceptingApplications =
    (opp.computedStatus === "open" && !isDeadlinePassed) ||
    (opp.computedStatus === "in_progress" && opp.applicationDeadline != null && !isDeadlinePassed);

  // Tier 1: Opportunities that have applications open
  if (isAcceptingApplications) {
    return 1;
  }
  // Tier 2: With coming soon
  if (opp.computedStatus === "coming_soon") {
    return 2;
  }
  // Tier 3: Applications closed but in progress
  if (opp.computedStatus === "in_progress") {
    return 3;
  }
  // Tier 4: Applications closed (not in progress), including an 'open' status whose deadline passed
  if (opp.computedStatus === "closed" || opp.computedStatus === "open") {
    return 4;
  }
  // Tier 5: Drive completed
  if (opp.computedStatus === "completed") {
    return 5;
  }
  return 6;
}

export function isClosingSoon(
  opp: { computedStatus: string; applicationDeadline?: string | null },
  now = Date.now(),
): boolean {
  if (!opp.applicationDeadline) return false;
  const deadline = new Date(opp.applicationDeadline).getTime();
  if (isNaN(deadline)) return false;

  const diffMs = deadline - now;
  const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;

  // Applications closing in less than 5 days (must be in the future, <= 5 days)
  if (diffMs <= 0 || diffMs > FIVE_DAYS_MS) return false;

  // If completed, closed, or coming_soon, applications are not closing soon
  if (
    opp.computedStatus === "completed" ||
    opp.computedStatus === "closed" ||
    opp.computedStatus === "coming_soon"
  ) {
    return false;
  }

  return true;
}

