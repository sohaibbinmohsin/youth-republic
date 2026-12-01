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
/** Two city names fit on a drive card. A third becomes the Multiple cities tag. */
export const CARD_CITY_NAME_LIMIT = 2;
export const MULTIPLE_CITIES_LABEL = "Multiple cities";

/** Every city on a drive. A comma-separated list is several cities; "City - Venue" is still one. */
export function noticeboardDriveCities(opp: NoticeboardCitySource): string[] {
  const fromCity = citiesFromStoredValue(opp.city);
  if (fromCity.length > 0) return fromCity;
  return citiesFromStoredValue(opp.location);
}

function citiesFromStoredValue(value: string | null | undefined): string[] {
  const raw = value?.trim() ?? "";
  if (!raw) return [];
  const seen = new Set<string>();
  const cities: string[] = [];
  for (const part of raw.split(",")) {
    const city = deriveNoticeboardCity(part);
    if (!city) continue;
    const key = city.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cities.push(city);
  }
  return cities;
}

export function noticeboardFilterCity(opp: NoticeboardCitySource): string | null {
  return noticeboardDriveCities(opp)[0] ?? null;
}

/** Comma-separated names while they fit on a card, otherwise the Multiple cities tag. */
export function cardCityLabel(cities: string[]): string {
  if (cities.length === 0) return "";
  if (cities.length <= CARD_CITY_NAME_LIMIT) return cities.join(", ");
  return MULTIPLE_CITIES_LABEL;
}

/** Key details says City for one city and Cities once there is more than one. */
export function driveCityDetailLabel(count: number): string {
  return count > 1 ? "Cities" : "City";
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
    for (const city of noticeboardDriveCities(opp)) add(city);
  }

  return cities;
}
