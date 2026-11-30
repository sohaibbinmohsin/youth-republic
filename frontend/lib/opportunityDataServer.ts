import { cache } from "react";
import { getPublicSupabaseClient } from "@/lib/supabase/publicClient";
import { isPubliclyShareableOpportunity, PUBLIC_OPPORTUNITY_SELECT } from "./publicOpportunity";
import { PROTOTYPE_SEED_OPPORTUNITIES, type OpportunityDetailRow } from "./opportunityData";

/**
 * Wrapped in cache() because generateMetadata and the page body both ask for
 * the same opportunity — without it that's two identical Supabase round-trips
 * per request. cache() dedupes them within a single render.
 */
export const fetchOpportunityServer = cache(async (id: string): Promise<OpportunityDetailRow | null> => {
  if (PROTOTYPE_SEED_OPPORTUNITIES[id]) {
    return PROTOTYPE_SEED_OPPORTUNITIES[id];
  }

  try {
    // Anon, cookieless — keeps callers statically renderable.
    const supabase = getPublicSupabaseClient();
    const { data, error } = await supabase
      .from("opportunities")
      .select(PUBLIC_OPPORTUNITY_SELECT)
      .eq("id", id)
      .single();

    if (data && !error) {
      // Drafts and deactivated drives are admin-only, even by direct link.
      if (!isPubliclyShareableOpportunity(data as { status_override?: string | null; deactivated_at?: string | null })) {
        return null;
      }
      return data as unknown as OpportunityDetailRow;
    }
  } catch {
    // Continue to prototype fallback match
  }

  const matched = Object.values(PROTOTYPE_SEED_OPPORTUNITIES).find((o) => o.id === id);
  if (matched) return matched;

  return null;
});
