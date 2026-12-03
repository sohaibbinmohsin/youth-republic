/**
 * Canonical Pakistan cities and provinces synced with `pak-geodata@0.11.0`
 * (79 verified cities across 7 provinces and administrative territories).
 *
 * Used by Edge Functions to strictly validate volunteer cities, derive the
 * canonical province automatically, and enforce country = "Pakistan".
 */

export const FIXED_COUNTRY = "Pakistan" as const;

export interface ResolvedPakistanLocation {
  city: string;
  province: string;
  country: typeof FIXED_COUNTRY;
}

const CANONICAL_CITIES: ReadonlyArray<readonly [id: string, name: string, province: string]> = [
  // Azad Jammu and Kashmir (7)
  ["muzaffarabad", "Muzaffarabad", "Azad Jammu and Kashmir"],
  ["mirpur", "Mirpur", "Azad Jammu and Kashmir"],
  ["rawalakot", "Rawalakot", "Azad Jammu and Kashmir"],
  ["kotli", "Kotli", "Azad Jammu and Kashmir"],
  ["bhimber", "Bhimber", "Azad Jammu and Kashmir"],
  ["bagh", "Bagh", "Azad Jammu and Kashmir"],
  ["pallandri", "Pallandri", "Azad Jammu and Kashmir"],
  // Balochistan (10)
  ["quetta", "Quetta", "Balochistan"],
  ["gwadar", "Gwadar", "Balochistan"],
  ["turbat", "Turbat", "Balochistan"],
  ["khuzdar", "Khuzdar", "Balochistan"],
  ["hub", "Hub", "Balochistan"],
  ["chaman", "Chaman", "Balochistan"],
  ["sibi", "Sibi", "Balochistan"],
  ["zhob", "Zhob", "Balochistan"],
  ["loralai", "Loralai", "Balochistan"],
  ["dera-murad-jamali", "Dera Murad Jamali", "Balochistan"],
  // Gilgit-Baltistan (7)
  ["gilgit", "Gilgit", "Gilgit-Baltistan"],
  ["skardu", "Skardu", "Gilgit-Baltistan"],
  ["karimabad-hunza", "Karimabad", "Gilgit-Baltistan"],
  ["chilas", "Chilas", "Gilgit-Baltistan"],
  ["aliabad-hunza", "Aliabad", "Gilgit-Baltistan"],
  ["gahkuch", "Gahkuch", "Gilgit-Baltistan"],
  ["khaplu", "Khaplu", "Gilgit-Baltistan"],
  // Islamabad Capital Territory (1)
  ["islamabad", "Islamabad", "Islamabad Capital Territory"],
  // Khyber Pakhtunkhwa (9)
  ["peshawar", "Peshawar", "Khyber Pakhtunkhwa"],
  ["abbottabad", "Abbottabad", "Khyber Pakhtunkhwa"],
  ["mardan", "Mardan", "Khyber Pakhtunkhwa"],
  ["mingora", "Mingora", "Khyber Pakhtunkhwa"],
  ["kohat", "Kohat", "Khyber Pakhtunkhwa"],
  ["dera-ismail-khan", "Dera Ismail Khan", "Khyber Pakhtunkhwa"],
  ["nowshera", "Nowshera", "Khyber Pakhtunkhwa"],
  ["swabi", "Swabi", "Khyber Pakhtunkhwa"],
  ["mansehra", "Mansehra", "Khyber Pakhtunkhwa"],
  // Punjab (37)
  ["lahore", "Lahore", "Punjab"],
  ["rawalpindi", "Rawalpindi", "Punjab"],
  ["faisalabad", "Faisalabad", "Punjab"],
  ["multan", "Multan", "Punjab"],
  ["gujranwala", "Gujranwala", "Punjab"],
  ["sialkot", "Sialkot", "Punjab"],
  ["bahawalpur", "Bahawalpur", "Punjab"],
  ["sargodha", "Sargodha", "Punjab"],
  ["gujrat", "Gujrat", "Punjab"],
  ["sheikhupura", "Sheikhupura", "Punjab"],
  ["sahiwal", "Sahiwal", "Punjab"],
  ["jhelum", "Jhelum", "Punjab"],
  ["kasur", "Kasur", "Punjab"],
  ["rahim-yar-khan", "Rahim Yar Khan", "Punjab"],
  ["attock", "Attock", "Punjab"],
  ["bahawalnagar", "Bahawalnagar", "Punjab"],
  ["chakwal", "Chakwal", "Punjab"],
  ["chiniot", "Chiniot", "Punjab"],
  ["chishtian", "Chishtian", "Punjab"],
  ["daska", "Daska", "Punjab"],
  ["dera-ghazi-khan", "Dera Ghazi Khan", "Punjab"],
  ["gojra", "Gojra", "Punjab"],
  ["hafizabad", "Hafizabad", "Punjab"],
  ["jhang", "Jhang", "Punjab"],
  ["jaranwala", "Jaranwala", "Punjab"],
  ["kamalia", "Kamalia", "Punjab"],
  ["khanewal", "Khanewal", "Punjab"],
  ["kot-addu", "Kot Addu", "Punjab"],
  ["mandi-bahauddin", "Mandi Bahauddin", "Punjab"],
  ["muridke", "Muridke", "Punjab"],
  ["muzaffargarh", "Muzaffargarh", "Punjab"],
  ["okara", "Okara", "Punjab"],
  ["samundri", "Samundri", "Punjab"],
  ["taxila", "Taxila", "Punjab"],
  ["vehari", "Vehari", "Punjab"],
  ["wah-cantt", "Wah Cantt", "Punjab"],
  ["wazirabad", "Wazirabad", "Punjab"],
  // Sindh (8)
  ["karachi", "Karachi", "Sindh"],
  ["hyderabad", "Hyderabad", "Sindh"],
  ["sukkur", "Sukkur", "Sindh"],
  ["larkana", "Larkana", "Sindh"],
  ["nawabshah", "Nawabshah", "Sindh"],
  ["mirpur-khas", "Mirpur Khas", "Sindh"],
  ["jacobabad", "Jacobabad", "Sindh"],
  ["shikarpur", "Shikarpur", "Sindh"],
];

const CITY_LOOKUP = new Map<string, ResolvedPakistanLocation>();
for (const [id, name, province] of CANONICAL_CITIES) {
  const entry: ResolvedPakistanLocation = { city: name, province, country: FIXED_COUNTRY };
  CITY_LOOKUP.set(id.toLowerCase(), entry);
  CITY_LOOKUP.set(name.toLowerCase(), entry);
}

/**
 * Resolves a city input (canonical name or slug) to its canonical
 * `{ city, province, country: "Pakistan" }` tuple, or `null` if not in
 * the official pak-geodata list.
 */
export function resolvePakistanCity(input: unknown): ResolvedPakistanLocation | null {
  if (typeof input !== "string") return null;
  const key = input.trim().toLowerCase();
  if (!key) return null;
  return CITY_LOOKUP.get(key) ?? null;
}
