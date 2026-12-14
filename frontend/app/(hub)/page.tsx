"use client";

import { useEffect, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { NoticeboardHub, type OpportunityItem } from "@/components/NoticeboardHub";
import { computeOpportunityStatus } from "@/lib/opportunityStatus";

export default function Home() {
  const [opportunities, setOpportunities] = useState<OpportunityItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      const supabase = getBrowserSupabaseClient();

      try {
        const { data: opps } = await supabase
          .from("opportunities")
          .select("id, name, type, location, city, venue, is_online, description, cover_image_url, organization_id, chapter_id, status_override, application_open_at, application_deadline, activity_start_at, activity_end_at, deactivated_at, created_at, organizations(id, name, logo_url, brand_color)")
          .is("deactivated_at", null)
          // Drafts, pending_approval, and rejected drives are admin-only until published.
          .or("status_override.is.null,status_override.not.in.(draft,pending_approval,rejected)")
          .order("created_at", { ascending: false });

        if (opps) {
          const chapterIds = Array.from(
            new Set(
              opps
                .map((row: any) => row.chapter_id)
                .filter((id: unknown): id is string => typeof id === "string" && id.length > 0),
            ),
          );
          const chapterMap = new Map<string, { name: string; logo_url: string | null }>();
          if (chapterIds.length > 0) {
            const { data: chapters } = await supabase
              .from("chapters")
              .select("id, name, logo_url")
              .in("id", chapterIds);
            for (const ch of chapters ?? []) {
              chapterMap.set(ch.id, { name: ch.name, logo_url: ch.logo_url ?? null });
            }
          }

          const items: OpportunityItem[] = opps.map((row: any) => {
            const org = row.organizations ?? {};
            const ch = row.chapter_id ? chapterMap.get(row.chapter_id) : undefined;
            return {
              id: row.id,
              name: row.name,
              type: row.type,
              location: row.location,
              city: row.city ?? row.location ?? "Lahore",
              venue: row.venue ?? null,
              isOnline: Boolean(row.is_online),
              description: row.description,
              coverImageUrl: row.cover_image_url ?? null,
              organizationId: row.organization_id,
              organizationName: org.name ?? "Youth Republic Partner",
              organizationLogoUrl: org.logo_url ?? null,
              organizationBrandColor: org.brand_color ?? null,
              chapterId: row.chapter_id ?? null,
              chapterName: ch?.name ?? null,
              chapterLogoUrl: ch?.logo_url ?? null,
              computedStatus: computeOpportunityStatus({
                statusOverride: row.status_override,
                applicationOpenAt: row.application_open_at,
                applicationDeadline: row.application_deadline,
                activityStartAt: row.activity_start_at,
                activityEndAt: row.activity_end_at,
                deactivatedAt: row.deactivated_at,
              }),
              applicationOpenAt: row.application_open_at,
              applicationDeadline: row.application_deadline,
              activityStartAt: row.activity_start_at,
              activityEndAt: row.activity_end_at,
              createdAt: row.created_at,
            };
          });
          setOpportunities(items);
        }
      } catch {
        // If query fails, proceed with empty list
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  return (
    <NoticeboardHub
      initialOpportunities={opportunities}
      isLoading={isLoading}
    />
  );
}
