/**
 * Curated datasets and similarity search functions for City, Province, Country,
 * and Educational Institutions (schools, colleges, universities + branches).
 *
 * City, Province, and Educational Institution data are powered directly by `pak-geodata`.
 */

import {
  getAllCities,
  getAllProvinces,
  getCityById,
  getProvinceById,
  CITY_COLLOQUIAL_ALIASES,
} from "pak-geodata";
import {
  getAllInstitutions,
  searchInstitutions,
  type InstitutionCategory,
  type PakistanInstitution,
} from "pak-geodata/institutions";

export type { InstitutionCategory, PakistanInstitution };

export interface InstitutionEntry {
  id: string;
  label: string;
  category: InstitutionCategory;
  aliases?: string[];
  branches?: string[];
}

export const INSTITUTION_CATEGORY_LABELS: Record<InstitutionCategory, string> = {
  school: "School",
  college: "College",
  university: "University",
};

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
  sadiqabad: ["Sadikabad"],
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

const RAW_INSTITUTIONS: PakistanInstitution[] = getAllInstitutions();

function formatInstitutionSecondary(inst: PakistanInstitution): string {
  const categoryLabel = INSTITUTION_CATEGORY_LABELS[inst.category];
  const shortAlias = inst.aliases.find(
    (a) => a.length <= 16 && a.toLowerCase() !== inst.name.toLowerCase(),
  );
  return shortAlias ? `${categoryLabel} · ${shortAlias}` : categoryLabel;
}

function toInstitutionAutocompleteItem(inst: PakistanInstitution): AutocompleteItem {
  const aliases = Array.from(new Set(inst.aliases.filter(Boolean)));
  return {
    id: inst.id,
    label: inst.name,
    secondary: formatInstitutionSecondary(inst),
    ...(aliases.length > 0 ? { aliases } : {}),
  };
}

export const INSTITUTION_ENTRIES: InstitutionEntry[] = RAW_INSTITUTIONS.map((inst) => ({
  id: inst.id,
  label: inst.name,
  category: inst.category,
  ...(inst.aliases.length > 0 ? { aliases: [...inst.aliases] } : {}),
  ...(inst.branches.length > 0 ? { branches: inst.branches.map((b) => b.name) } : {}),
}));

export const INSTITUTIONS: AutocompleteItem[] = RAW_INSTITUTIONS.map(toInstitutionAutocompleteItem);

const INSTITUTION_ITEM_BY_ID = new Map<string, AutocompleteItem>();
const RAW_INSTITUTION_BY_LABEL = new Map<string, PakistanInstitution>();
const INSTITUTION_ENTRY_BY_LABEL = new Map<string, InstitutionEntry>();

for (let i = 0; i < RAW_INSTITUTIONS.length; i++) {
  const raw = RAW_INSTITUTIONS[i];
  const item = INSTITUTIONS[i];
  const entry = INSTITUTION_ENTRIES[i];
  INSTITUTION_ITEM_BY_ID.set(raw.id.toLowerCase(), item);
  RAW_INSTITUTION_BY_LABEL.set(raw.name.toLowerCase(), raw);
  INSTITUTION_ENTRY_BY_LABEL.set(raw.name.toLowerCase(), entry);
}

/** Finds a catalog institution by exact canonical label (case-insensitive). */
export function findInstitutionByLabel(label: string | null | undefined): InstitutionEntry | undefined {
  if (!label) return undefined;
  return INSTITUTION_ENTRY_BY_LABEL.get(label.trim().toLowerCase());
}

/** Returns the branch/campus options (with aliases & city context) for an institution, or `[]` if it has none. */
export function getInstitutionBranches(institutionLabel: string | null | undefined): AutocompleteItem[] {
  if (!institutionLabel) return [];
  const raw = RAW_INSTITUTION_BY_LABEL.get(institutionLabel.trim().toLowerCase());
  if (!raw || raw.branches.length === 0) return [];

  return raw.branches.map((branch) => {
    const cityName = getCityById(branch.cityId)?.name ?? "";
    const nameLower = branch.name.toLowerCase();
    const aliases = Array.from(
      new Set([
        ...branch.aliases,
        ...(cityName && !nameLower.includes(cityName.toLowerCase()) ? [cityName] : []),
      ]),
    );

    const primaryAlias = branch.aliases.find(
      (a) => a.toLowerCase() !== nameLower && a.length <= 24,
    );
    const secondary = primaryAlias ?? (cityName && !nameLower.includes(cityName.toLowerCase()) ? cityName : undefined);

    return {
      id: branch.id,
      label: branch.name,
      ...(secondary ? { secondary } : {}),
      ...(aliases.length > 0 ? { aliases } : {}),
    };
  });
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

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

/**
 * Searches verified Pakistani educational institutions directly via
 * `pak-geodata/institutions`'s multi-alias, branch-alias, and token-fuzzy
 * search engine (e.g. "smiu", "paf chapter", "sindh madarsatui islam university").
 */
export function searchInstitutionItems(query: string, limit = 8): AutocompleteItem[] {
  const trimmed = query.trim();
  if (!trimmed || limit <= 0) return [];

  return searchInstitutions(trimmed, { limit }).map(
    (inst) => INSTITUTION_ITEM_BY_ID.get(inst.id.toLowerCase()) ?? toInstitutionAutocompleteItem(inst),
  );
}

/**
 * Searches and ranks items based on query similarity (supports aliases and multi-token matching).
 */
export function searchSimilarItems(query: string, items: AutocompleteItem[], limit = 6): AutocompleteItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const qTokens = tokenize(q);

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

    // Alias exact match (e.g. "lums" === "LUMS", "smiu" === "SMIU", "paf chapter" === "PAF Chapter")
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
      results.push({ item, score: 45 });
      continue;
    }

    // Multi-token match across label + aliases + secondary
    if (qTokens.length >= 2) {
      const haystack = [labelLower, secondaryLower, ...aliases.map((a) => a.toLowerCase())].join(" ");
      if (qTokens.every((tok) => haystack.includes(tok))) {
        results.push({ item, score: 35 });
        continue;
      }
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
