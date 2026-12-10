import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import {
  computeOpportunityStatus,
  getOpportunityBadgeConfig,
  isOpportunityLive,
  formatOpportunityDate,
} from "@/lib/opportunityStatus";
import { LiveIndicator } from "@/components/LiveIndicator";
import { OrgAvatar } from "@/components/OrgAvatar";
import { isDisplayableLogo } from "@/lib/orgLogo";
import { DuotoneArt, getOrgConfig } from "@/components/DuotoneArt";
import { coverBackgroundImage } from "@/lib/coverImage";
import { fetchOpportunityServer as fetchOpportunity } from "@/lib/opportunityDataServer";
import { resolveOpportunityPresenter } from "@/lib/opportunityData";
import { ApplyHint } from "@/components/ApplyHint";
import { OpportunityVerificationNotice } from "@/components/UnverifiedProfileNoticeCard";
import { buildOpportunityShareMetadata, getPublicSiteUrl, toShareDrive } from "@/lib/og/shareCard";
import {
  MULTIPLE_CITIES_LABEL,
  cardCityLabel,
  driveCityDetailLabel,
  noticeboardDriveCities,
} from "@/lib/noticeboardCities";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const opp = await fetchOpportunity(id);
  if (!opp) return {};

  // Server-rendered into the document <head>. Crawlers do not need JS.
  return buildOpportunityShareMetadata(toShareDrive(opp), getPublicSiteUrl());
}

// No cookies / no auth read here, so the route is static and served from
// Next's Full Route Cache — repeat visits render with no loader, for every
// visitor, in dev and prod. It re-renders in the background at most this
// often, so an edited drive still shows through within ~2 minutes. The one
// auth-dependent bit (the Apply hint) lives in a client island, <ApplyHint>.
// Cache the rendered page. `force-static` + revalidate turns this into ISR
// for arbitrary [id]s: each opportunity is rendered on first request, served
// from cache (no loader, any visitor, dev and prod) on every request after,
// and re-rendered in the background at most every 120s so an edited drive
// still shows through. The one auth-dependent bit is the <ApplyHint> island.
export const dynamic = "force-static";
export const revalidate = 120;

export default async function OpportunityDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const opp = await fetchOpportunity(id);
  if (!opp) notFound();

  const status = computeOpportunityStatus({
    statusOverride: opp.status_override,
    applicationOpenAt: opp.application_open_at,
    applicationDeadline: opp.application_deadline,
    activityStartAt: opp.activity_start_at,
    activityEndAt: opp.activity_end_at,
    deactivatedAt: opp.deactivated_at,
  });

  const isDeadlinePassed = opp.application_deadline
    ? new Date(opp.application_deadline).getTime() < Date.now()
    : false;
  const isAcceptingApplications =
    status === "open" || (status === "in_progress" && !isDeadlinePassed);

  const presenter = resolveOpportunityPresenter(opp);
  const orgConf = getOrgConfig(presenter.name);
  const orgColor = presenter.brandColor ?? orgConf.color;
  const orgMonogram = orgConf.monogram;

  const driveCities = noticeboardDriveCities(opp);
  const causeKey = (opp.type || "").toLowerCase();
  const tagClass =
    causeKey === "environment" ? "tag--env" :
    causeKey === "health" ? "tag--hea" :
    causeKey === "education" ? "tag--edu" :
    causeKey === "community" ? "tag--com" : "";

  const typeLabel = opp.type
    ? opp.type.charAt(0).toUpperCase() + opp.type.slice(1).toLowerCase()
    : "";

  const badge = getOpportunityBadgeConfig(status, isAcceptingApplications, {
    applicationDeadline: opp.application_deadline,
  });
  const isLive = isOpportunityLive(status);
  const dateHint = formatOpportunityDate({
    computedStatus: status,
    applicationDeadline: opp.application_deadline,
    applicationOpenAt: opp.application_open_at,
    activityStartAt: opp.activity_start_at,
    activityEndAt: opp.activity_end_at,
  });

  const coverImage = coverBackgroundImage(opp.cover_image_url);
  const cityLabel = cardCityLabel(driveCities);
  const locationDisplay = opp.is_online
    ? "Online"
    : cityLabel === MULTIPLE_CITIES_LABEL
      ? MULTIPLE_CITIES_LABEL
      : driveCities.length > 1
        ? opp.venue?.trim()
          ? `${opp.venue.trim()}, ${cityLabel}`
          : cityLabel
        : (opp.location ?? opp.city ?? "Lahore");

  return (
    <section data-route="opportunity" className="pb-12">
      {/* Breadcrumb */}
      <Link className="crumb" href="/">
        ← Back to all opportunities
      </Link>

      {/* Clean Top Cover Banner with Logo Layover */}
      <div className="detail-cover">
        <div className="detail-cover__frame">
          {/* Same poster the noticeboard uses when a drive has no cover.
              It stays underneath the photo so a missing or failed file
              shows that poster instead of a broken-image icon. */}
          <DuotoneArt type={opp.type} monogram={orgMonogram} isDetail={true} />
          {coverImage && (
            <div
              className="detail-cover__photo"
              role="img"
              aria-label={opp.name}
              style={{ backgroundImage: coverImage }}
            />
          )}
        </div>

        {/* Category Tag on the image (Top-Left) */}
        {typeLabel && (
          <div className="detail-cover__top-tag">
            <span className={`tag-category ${tagClass}`}>{typeLabel}</span>
          </div>
        )}

        {/* ONLY LOGO AS LAYOVER (Straddling bottom edge of cover banner) */}
        <div className="detail-cover__logo-layover">
          {isDisplayableLogo(presenter.logoUrl) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={presenter.logoUrl}
              alt={presenter.name ? `${presenter.name} logo` : "Organization logo"}
              className="detail-cover__avatar"
              style={{ background: "#FFFFFF", objectFit: "contain", padding: "2px" }}
            />
          ) : (
            <span
              className="detail-cover__avatar"
              style={{ background: orgColor }}
            >
              {orgMonogram}
            </span>
          )}
          <span className="detail-cover__org-badge">{presenter.name}</span>
        </div>
      </div>

      <div className="pane">
        {/* Left Column: Detail */}
        <div className="detail">
          <div className="detail-title-row">
            <h1 className="display">{opp.name}</h1>
            {isLive && <LiveIndicator />}
          </div>

          <div className="detail__meta">
            <span>{locationDisplay}</span>
            <span className="dot">·</span>
            <span className={`pill ${badge.pillClass}`}>{badge.label}</span>
          </div>

          {opp.description && (
            <p className="lead">{opp.description}</p>
          )}

          <div className="detail__body">
            {opp.about && opp.about.split("\n\n").map((para, i) => (
              <p key={i}>{para}</p>
            ))}

            {opp.duties && opp.duties.length > 0 && (
              <>
                <h2>What you’ll do</h2>
                <ul>
                  {opp.duties.map((duty, idx) => (
                    <li key={idx}>{duty}</li>
                  ))}
                </ul>
              </>
            )}

            {opp.eligibility && opp.eligibility.length > 0 && (
              <>
                <h2>Who can apply</h2>
                <ul>
                  {opp.eligibility.map((req, idx) => (
                    <li key={idx}>{req}</li>
                  ))}
                </ul>
              </>
            )}

            {opp.what_to_bring && opp.what_to_bring.length > 0 && (
              <>
                <h2>What to bring</h2>
                <ul>
                  {opp.what_to_bring.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </>
            )}

            {presenter.about && (
              <>
                <h2>About {presenter.name}</h2>
                <p>{presenter.about}</p>
              </>
            )}
          </div>
        </div>

        {/* Right Aside: Key Details Card + Unverified Notice */}
        <div className="pane__aside-stack">
        <aside className="pane__aside aside-cta">
          {/* Organization/Chapter Header Badge with Purple Verified Tick */}
          <div className="flex items-center gap-2.5 pb-3 mb-3 border-b border-[#E7E4DC]">
            <OrgAvatar name={presenter.name} logoUrl={presenter.logoUrl} color={orgColor} size="md" className="shadow-xs" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-['Oswald'] font-bold text-[17px] leading-tight text-[#24262D] truncate">
                  {presenter.name}
                </span>
                {/* Purple Verified Circular Rosette Badge */}
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  className="shrink-0"
                  aria-label="Verified Organization"
                >
                  <title>Verified Organization</title>
                  <path
                    d="M22.5 12.5c0-1.58-.88-2.95-2.15-3.6.15-.44.24-.91.24-1.4 0-2.21-1.79-4-4-4-.49 0-.96.09-1.4.24C14.55 2.48 13.18 1.6 11.6 1.6S8.65 2.48 8.01 3.74c-.44-.15-.91-.24-1.4-.24-2.21 0-4 1.79-4 4 0 .49.09.96.24 1.4C1.59 9.55.71 10.92.71 12.5s.88 2.95 2.14 3.6c-.15.44-.24.91-.24 1.4 0 2.21 1.79 4 4 4 .49 0 .96-.09 1.4-.24.64 1.26 2.01 2.14 3.59 2.14s2.95-.88 3.59-2.14c.44.15.91.24 1.4.24 2.21 0 4-1.79 4-4 0-.49-.09-.96-.24-1.4 1.27-.65 2.15-2.02 2.15-3.6z"
                    fill="#941A80"
                  />
                  <path
                    d="M8.5 12.5l2.5 2.5 5-5"
                    stroke="white"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            </div>
          </div>

          <h3>Key details</h3>
          <dl className="facts">
            {!opp.is_online && (
              <>
                <dt>{driveCityDetailLabel(driveCities.length)}</dt>
                <dd>
                  {driveCities.length > 1
                    ? driveCities.join(", ")
                    : opp.city || opp.location?.split(" · ")[0] || "Lahore"}
                </dd>
                {Boolean(opp.venue?.trim() || (opp.location?.includes(" · ") && opp.location.split(" · ").slice(1).join(" · ").trim())) && (
                  <>
                    <dt>Venue</dt>
                    <dd>{opp.venue?.trim() || opp.location?.split(" · ").slice(1).join(" · ").trim()}</dd>
                  </>
                )}
              </>
            )}

            <dt>Format</dt>
            <dd>{opp.is_online ? "Online" : "In person"}</dd>

            {status === "coming_soon" && opp.application_open_at && (
              <>
                <dt>Applications open</dt>
                <dd>
                  {new Date(opp.application_open_at).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </dd>
              </>
            )}

            {opp.application_deadline && (
              <>
                <dt>Deadline</dt>
                <dd>
                  {new Date(opp.application_deadline).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </dd>
              </>
            )}

            {opp.activity_start_at && (
              <>
                <dt>Activity starts</dt>
                <dd>
                  {new Date(opp.activity_start_at).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </dd>
              </>
            )}

            {opp.capacity !== null && opp.capacity !== undefined && (
              <>
                <dt>Capacity</dt>
                <dd>{opp.capacity} volunteers</dd>
              </>
            )}
          </dl>

          {/* CTA & Status handling */}
          <div className="pt-2">
            {isAcceptingApplications && (
              <>
                <Link className="btn btn--primary btn--block text-center" href={`/apply/${opp.id}`}>
                  Apply
                </Link>
                <ApplyHint status={status} />
              </>
            )}

            {status === "coming_soon" && (
              <>
                <button
                  type="button"
                  disabled
                  className="btn btn--block cursor-not-allowed bg-[#E2DCCE] text-[#3D3B36] font-['Oswald'] font-bold text-sm tracking-wide py-3 px-4 rounded-xl border border-[#CDC4B3] text-center shadow-xs"
                >
                  Applications Open Soon
                </button>
                <p className="hint text-center">
                  {opp.application_open_at
                    ? `Applications open on ${new Date(opp.application_open_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.`
                    : "Applications for this drive will open shortly."}
                </p>
              </>
            )}

            {status === "in_progress" && !isAcceptingApplications && (
              <>
                <button
                  type="button"
                  disabled
                  className="btn btn--block cursor-not-allowed bg-[#E2DCCE] text-[#3D3B36] font-['Oswald'] font-bold text-sm tracking-wide py-3 px-4 rounded-xl border border-[#CDC4B3] text-center shadow-xs"
                >
                  Drive In Progress
                </button>
                <p className="hint text-center">This drive is underway. Applications are closed.</p>
              </>
            )}

            {status === "completed" && (
              <>
                <button
                  type="button"
                  disabled
                  className="btn btn--block cursor-not-allowed bg-[#E2DCCE] text-[#3D3B36] font-['Oswald'] font-bold text-sm tracking-wide py-3 px-4 rounded-xl border border-[#CDC4B3] text-center shadow-xs"
                >
                  Drive Completed
                </button>
                <p className="hint text-center">This volunteer program has concluded.</p>
              </>
            )}

            {status === "closed" && (
              <>
                <button
                  type="button"
                  disabled
                  className="btn btn--block cursor-not-allowed bg-[#E2DCCE] text-[#3D3B36] font-['Oswald'] font-bold text-sm tracking-wide py-3 px-4 rounded-xl border border-[#CDC4B3] text-center shadow-xs"
                >
                  Applications Closed
                </button>
                <p className="hint text-center">The application deadline for this drive has passed.</p>
              </>
            )}
          </div>
        </aside>
        <OpportunityVerificationNotice />
        </div>
      </div>

      {/* Mobile Sticky Action Bar: rendered only when accepting applications */}
      {isAcceptingApplications && (
        <div className="mobile-action-bar" aria-label="Quick apply bar">
          <div className="mobile-action-bar__content">
            {dateHint && (
              <div className="mobile-action-bar__date">
                <span className="mobile-action-bar__label">Deadline</span>
                <span className="mobile-action-bar__value">{dateHint}</span>
              </div>
            )}
            <Link
              href={`/apply/${opp.id}`}
              className="btn btn--primary mobile-action-bar__btn"
            >
              Apply
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
