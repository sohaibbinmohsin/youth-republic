/**
 * Cities for the public noticeboard filter.
 * A drive may store a combined "City - Venue" string in location (and, after
 * the city backfill, in city as well). The filter lists the city once.
 */

const COMBINED_LOCATION_SEPARATOR = /\s+(?:[-–—]|·)\s+/;

export const NOTICEBOARD_DEFAULT_CITIES = [
  "Lahore",
  "Islamabad",
  "Karachi",
  "Rawalpindi",
  "Murree",
];

export interface NoticeboardCitySource {
  city?: string | null;
  location?: string | null;
}

/** City name from a plain city or the part before a "City - Venue" separator. */
export function deriveNoticeboardCity(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  const head = trimmed.split(COMBINED_LOCATION_SEPARATOR)[0]?.trim() ?? "";
  if (!head || head.toLowerCase() === "online") return null;
  return head;
}

/**
 * Prefer the city field. When that field is empty, or itself a combined
 * location, use the city named before the separator.
 */
export function noticeboardFilterCity(opp: NoticeboardCitySource): string | null {
  const fromCity = deriveNoticeboardCity(opp.city);
  if (fromCity) return fromCity;
  return deriveNoticeboardCity(opp.location);
}

export function collectNoticeboardCities(
  opportunities: NoticeboardCitySource[] | null | undefined,
): string[] {
  const seen = new Set<string>();
  const cities: string[] = [];

  const add = (city: string) => {
    const trimmed = city.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    cities.push(trimmed);
  };

  for (const city of NOTICEBOARD_DEFAULT_CITIES) add(city);
  for (const opp of opportunities ?? []) {
    const city = noticeboardFilterCity(opp);
    if (city) add(city);
  }

  return cities;
}
