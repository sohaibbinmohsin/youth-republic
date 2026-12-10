/**
 * Columns the anonymous drive page may read. Staff bookkeeping
 * (created_by, chapter_id) and the application form schema stay off this
 * query. Signed-in applicants load application_form from the apply flow.
 */
export const PUBLIC_OPPORTUNITY_COLUMNS = [
  "id",
  "name",
  "type",
  "description",
  "about",
  "duties",
  "eligibility",
  "what_to_bring",
  "location",
  "city",
  "venue",
  "is_online",
  "application_open_at",
  "application_deadline",
  "activity_start_at",
  "activity_end_at",
  "capacity",
  "status_override",
  "deactivated_at",
  "organization_id",
  "cover_image_url",
] as const;

export const PUBLIC_ORGANIZATION_COLUMNS = [
  "id",
  "name",
  "about",
  "logo_url",
  "brand_color",
] as const;

/** Must never appear on the public page or its share-image query. */
export const PRIVATE_OPPORTUNITY_COLUMNS = [
  "created_by",
  "application_form",
  "chapter_id",
] as const;

export const PUBLIC_OPPORTUNITY_SELECT = `${PUBLIC_OPPORTUNITY_COLUMNS.join(", ")}, organizations(${PUBLIC_ORGANIZATION_COLUMNS.join(", ")})`;

export const NON_PUBLIC_OPPORTUNITY_STATUSES = [
  "draft",
  "pending_approval",
  "rejected",
] as const;

const NON_PUBLIC_STATUS_SET = new Set<string>(NON_PUBLIC_OPPORTUNITY_STATUSES);

export function isPubliclyShareableOpportunity(row: {
  status_override?: string | null;
  deactivated_at?: string | null;
}): boolean {
  if (row.deactivated_at) return false;
  if (row.status_override && NON_PUBLIC_STATUS_SET.has(row.status_override)) return false;
  return true;
}
