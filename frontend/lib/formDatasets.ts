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

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

const INSTITUTION_SEARCH_TOKENS: ReadonlyArray<{
  item: AutocompleteItem;
  tokens: string[];
}> = RAW_INSTITUTIONS.map((raw, idx) => {
  const tokSet = new Set<string>([
    ...tokenize(raw.name),
    ...raw.aliases.flatMap((a) => tokenize(a)),
  ]);
  return {
    item: INSTITUTIONS[idx],
    tokens: Array.from(tokSet),
  };
});

/**
 * Searches verified Pakistani educational institutions using `pak-geodata`'s
 * multi-alias/branch ranking engine, with a token-level fuzzy fallback for
 * multi-word spelling typos (e.g. "sindh madarsatui islam university").
 */
export function searchInstitutionItems(query: string, limit = 8): AutocompleteItem[] {
  const trimmed = query.trim();
  if (!trimmed || limit <= 0) return [];

  const primary = searchInstitutions(trimmed, { limit });
  const results: AutocompleteItem[] = [];
  const seen = new Set<string>();

  for (const inst of primary) {
    const item = INSTITUTION_ITEM_BY_ID.get(inst.id.toLowerCase()) ?? toInstitutionAutocompleteItem(inst);
    if (!seen.has(item.id)) {
      seen.add(item.id);
      results.push(item);
    }
  }

  if (results.length >= limit) {
    return results.slice(0, limit);
  }

  // Token-level fuzzy fallback for multi-word typos beyond full-string edit distance 2
  const qTokens = tokenize(trimmed);
  if (qTokens.length >= 2) {
    const fuzzyHits: { item: AutocompleteItem; score: number }[] = [];

    for (const candidate of INSTITUTION_SEARCH_TOKENS) {
      if (seen.has(candidate.item.id)) continue;

      let totalPenalty = 0;
      let exactOrNearMatches = 0;
      let allMatched = true;

      for (const qTok of qTokens) {
        const maxDist = qTok.length >= 9 ? 3 : qTok.length >= 6 ? 2 : qTok.length >= 4 ? 1 : 0;
        let bestDist = maxDist + 1;

        for (const cTok of candidate.tokens) {
          if (cTok === qTok || cTok.startsWith(qTok)) {
            bestDist = 0;
            break;
          }
          if (maxDist > 0 && Math.abs(cTok.length - qTok.length) <= maxDist) {
            const dist = levenshteinDistance(qTok, cTok);
            if (dist < bestDist) {
              bestDist = dist;
              if (bestDist === 1) break;
            }
          }
        }

        if (bestDist > maxDist) {
          allMatched = false;
          break;
        }
        totalPenalty += bestDist;
        if (bestDist <= 1) exactOrNearMatches++;
      }

      if (allMatched && exactOrNearMatches >= Math.ceil(qTokens.length / 2)) {
        fuzzyHits.push({
          item: candidate.item,
          score: 100 - totalPenalty * 10 - candidate.item.label.length * 0.05,
        });
      }
    }

    fuzzyHits.sort((a, b) => b.score - a.score);
    for (const hit of fuzzyHits) {
      if (results.length >= limit) break;
      results.push(hit.item);
    }
  }

  return results.slice(0, limit);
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
