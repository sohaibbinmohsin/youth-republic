/**
 * Curated datasets and similarity search functions for City, Province, Country,
 * and Educational Institutions (schools, colleges, universities + branches).
 *
 * City and Province data are powered by `pak-geodata`.
 */

import {
  getAllCities,
  getAllProvinces,
  getProvinceById,
  CITY_COLLOQUIAL_ALIASES,
} from "pak-geodata";
import {
  INSTITUTION_ENTRIES,
  INSTITUTION_CATEGORY_LABELS,
  type InstitutionEntry,
  type InstitutionCategory,
} from "./institutionsData";

export type { InstitutionEntry, InstitutionCategory };
export { INSTITUTION_ENTRIES, INSTITUTION_CATEGORY_LABELS };

export interface AutocompleteItem {
  id: string;
  label: string;
  secondary?: string;
  aliases?: string[];
}

export const FIXED_COUNTRY = "Pakistan" as const;

export const COUNTRIES: AutocompleteItem[] = [
  { id: "pk", label: FIXED_COUNTRY },
];

const PROVINCE_SUPPLEMENTAL_ALIASES: Record<string, string[]> = {
  kpk: ["KPK", "KP"],
  balochistan: ["Baluchistan"],
  "islamabad-ict": ["ICT", "Islamabad", "Federal Capital"],
  "gilgit-baltistan": ["GB"],
  ajk: ["AJK", "Azad Kashmir"],
};

export const PAKISTAN_PROVINCES: AutocompleteItem[] = getAllProvinces().map((p) => ({
  id: p.id,
  label: p.name,
  aliases: [
    ...(p.urduName ? [p.urduName] : []),
    ...(PROVINCE_SUPPLEMENTAL_ALIASES[p.id] ?? []),
  ],
}));

const CITY_SUPPLEMENTAL_ALIASES: Record<string, string[]> = {
  "rahim-yar-khan": ["RYK"],
  "dera-ghazi-khan": ["DG Khan"],
  "dera-ismail-khan": ["DI Khan"],
  mingora: ["Swat"],
  "wah-cantt": ["Wah"],
  sahiwal: ["Montgomery"],
  nawabshah: ["Shaheed Benazirabad"],
  "mandi-bahauddin": ["MB Din"],
  "karimabad-hunza": ["Hunza"],
  "aliabad-hunza": ["Hunza"],
};

const FEATURED_CITY_IDS = [
  "lahore",
  "karachi",
  "islamabad",
  "rawalpindi",
  "faisalabad",
  "multan",
  "peshawar",
  "quetta",
  "gujranwala",
  "hyderabad",
  "sialkot",
  "bahawalpur",
  "sargodha",
  "sukkur",
  "abbottabad",
];
const featuredCityRank = new Map(FEATURED_CITY_IDS.map((id, idx) => [id, idx]));

export const CITIES: AutocompleteItem[] = getAllCities()
  .map((c) => {
    const provinceName = getProvinceById(c.provinceId)?.name ?? "";
    const aliases = Array.from(
      new Set([
        ...(CITY_COLLOQUIAL_ALIASES[c.id] ?? []),
        ...(CITY_SUPPLEMENTAL_ALIASES[c.id] ?? []),
        ...(c.urduName ? [c.urduName] : []),
      ]),
    );
    return {
      id: c.id,
      label: c.name,
      secondary: provinceName,
      ...(aliases.length > 0 ? { aliases } : {}),
    };
  })
  .sort((a, b) => {
    const ra = featuredCityRank.get(a.id);
    const rb = featuredCityRank.get(b.id);
    if (ra !== undefined || rb !== undefined) {
      return (ra ?? Number.MAX_SAFE_INTEGER) - (rb ?? Number.MAX_SAFE_INTEGER);
    }
    return a.label.localeCompare(b.label);
  });

const CITY_BY_KEY = new Map<string, AutocompleteItem>();
for (const city of CITIES) {
  CITY_BY_KEY.set(city.id.toLowerCase(), city);
  CITY_BY_KEY.set(city.label.toLowerCase(), city);
}

/**
 * Resolves a city string (canonical name or slug, case-insensitive) to its
 * canonical `pak-geodata` item, or `null` if not in the verified list.
 */
export function findCanonicalCity(value: string | null | undefined): AutocompleteItem | null {
  if (!value) return null;
  const key = value.trim().toLowerCase();
  if (!key) return null;
  return CITY_BY_KEY.get(key) ?? null;
}

/** Returns true when `value` matches a verified `pak-geodata` city. */
export function isCanonicalCity(value: string | null | undefined): boolean {
  return findCanonicalCity(value) !== null;
}

/** Returns the canonical province name for a verified `pak-geodata` city, or `""`. */
export function getProvinceForCity(cityName: string | null | undefined): string {
  return findCanonicalCity(cityName)?.secondary ?? "";
}

export const INSTITUTIONS: AutocompleteItem[] = INSTITUTION_ENTRIES.map((entry) => ({
  id: entry.id,
  label: entry.label,
  secondary: INSTITUTION_CATEGORY_LABELS[entry.category],
  ...(entry.aliases && entry.aliases.length > 0 ? { aliases: entry.aliases } : {}),
}));

const INSTITUTION_BY_LABEL = new Map<string, InstitutionEntry>();
for (const entry of INSTITUTION_ENTRIES) {
  INSTITUTION_BY_LABEL.set(entry.label.toLowerCase(), entry);
}

/** Finds a catalog institution by exact label (case-insensitive). */
export function findInstitutionByLabel(label: string | null | undefined): InstitutionEntry | undefined {
  if (!label) return undefined;
  return INSTITUTION_BY_LABEL.get(label.trim().toLowerCase());
}

/** Returns the branch/campus options for an institution, or `[]` if it has none. */
export function getInstitutionBranches(institutionLabel: string | null | undefined): AutocompleteItem[] {
  const entry = findInstitutionByLabel(institutionLabel);
  if (!entry?.branches || entry.branches.length === 0) return [];
  return entry.branches.map((branch, idx) => ({
    id: `${entry.id}_branch_${idx}`,
    label: branch,
  }));
}

/** Formats an institution and optional branch for display (e.g. headers, admin tables). */
export function formatInstitutionDisplay(
  institution: string | null | undefined,
  branch?: string | null,
): string {
  const inst = institution?.trim() ?? "";
  const br = branch?.trim() ?? "";
  if (!inst) return "";
  return br ? `${inst} — ${br}` : inst;
}

/**
 * Searches and ranks items based on query similarity.
 */
export function searchSimilarItems(query: string, items: AutocompleteItem[], limit = 6): AutocompleteItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const results: { item: AutocompleteItem; score: number }[] = [];

  for (const item of items) {
    const labelLower = item.label.toLowerCase();
    const secondaryLower = (item.secondary || "").toLowerCase();
    const aliases = item.aliases || [];

    // Exact label match
    if (labelLower === q) {
      results.push({ item, score: 100 });
      continue;
    }

    // Alias exact match (e.g. "lums" === "LUMS", "fast" === "FAST")
    const hasExactAlias = aliases.some((a) => a.toLowerCase() === q);
    if (hasExactAlias) {
      results.push({ item, score: 95 });
      continue;
    }

    // Starts with query
    if (labelLower.startsWith(q)) {
      results.push({ item, score: 85 - (labelLower.length - q.length) * 0.1 });
      continue;
    }

    // Word boundary start (e.g. "Punjab" in "University of the Punjab")
    const words = labelLower.split(/\s+/);
    const wordStarts = words.some((w) => w.startsWith(q));
    if (wordStarts) {
      results.push({ item, score: 75 });
      continue;
    }

    // Alias prefix match
    const aliasStarts = aliases.some((a) => a.toLowerCase().startsWith(q));
    if (aliasStarts) {
      results.push({ item, score: 70 });
      continue;
    }

    // Contains query in label
    if (labelLower.includes(q)) {
      results.push({ item, score: 50 });
      continue;
    }

    // Alias contains query
    const aliasContains = aliases.some((a) => a.toLowerCase().includes(q));
    if (aliasContains) {
      results.push({ item, score: 40 });
      continue;
    }

    // Secondary matches (e.g. typing "Punjab" matches cities in Punjab)
    if (secondaryLower && (secondaryLower.startsWith(q) || secondaryLower.includes(q))) {
      results.push({ item, score: 30 });
      continue;
    }
  }

  return results
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => r.item);
}
