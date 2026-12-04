import { describe, it, expect } from "vitest";
import {
  searchSimilarItems,
  searchInstitutionItems,
  INSTITUTIONS,
  INSTITUTION_ENTRIES,
  CITIES,
  PAKISTAN_PROVINCES,
  COUNTRIES,
  FIXED_COUNTRY,
  findCanonicalCity,
  getProvinceForCity,
  isCanonicalCity,
  findInstitutionByLabel,
  getInstitutionBranches,
  formatInstitutionDisplay,
} from "./formDatasets";

describe("formDatasets - pak-geodata@0.12.2 cities, provinces, and country", () => {
  it("loads all 136 verified cities and 7 provinces from pak-geodata", () => {
    expect(CITIES.length).toBe(136);
    expect(PAKISTAN_PROVINCES.length).toBe(7);
    expect(COUNTRIES).toEqual([{ id: "pk", label: "Pakistan" }]);
    expect(FIXED_COUNTRY).toBe("Pakistan");
  });

  it("resolves canonical cities (including 0.12.x additions) and auto-derives provinces", () => {
    expect(findCanonicalCity("lahore")?.label).toBe("Lahore");
    expect(getProvinceForCity("Lahore")).toBe("Punjab");
    expect(getProvinceForCity("Sadiqabad")).toBe("Punjab");
    expect(getProvinceForCity("Murree")).toBe("Punjab");
    expect(getProvinceForCity("Karachi")).toBe("Sindh");
    expect(getProvinceForCity("Dadu")).toBe("Sindh");
    expect(getProvinceForCity("Islamabad")).toBe("Islamabad Capital Territory");
    expect(getProvinceForCity("Peshawar")).toBe("Khyber Pakhtunkhwa");
    expect(getProvinceForCity("Bannu")).toBe("Khyber Pakhtunkhwa");
    expect(getProvinceForCity("Quetta")).toBe("Balochistan");
    expect(getProvinceForCity("Muzaffarabad")).toBe("Azad Jammu and Kashmir");
    expect(getProvinceForCity("Gilgit")).toBe("Gilgit-Baltistan");

    expect(isCanonicalCity("Lahore")).toBe(true);
    expect(isCanonicalCity("Sadiqabad")).toBe(true);
    expect(isCanonicalCity("Atlantis")).toBe(false);
    expect(getProvinceForCity("Atlantis")).toBe("");
  });

  it("finds cities by prefix, substring, and colloquial alias", () => {
    const lahore = searchSimilarItems("lah", CITIES);
    expect(lahore.some((c) => c.label === "Lahore")).toBe(true);

    const ryk = searchSimilarItems("RYK", CITIES);
    expect(ryk.some((c) => c.label === "Rahim Yar Khan")).toBe(true);

    const khi = searchSimilarItems("khi", CITIES);
    expect(khi.some((c) => c.label === "Karachi")).toBe(true);

    const sadik = searchSimilarItems("Sadikabad", CITIES);
    expect(sadik[0]?.label).toBe("Sadiqabad");
  });

  it("finds provinces by acronym or name", () => {
    const kpk = searchSimilarItems("KPK", PAKISTAN_PROVINCES);
    expect(kpk[0].label).toBe("Khyber Pakhtunkhwa");

    const punjab = searchSimilarItems("punj", PAKISTAN_PROVINCES);
    expect(punjab[0].label).toBe("Punjab");
  });
});

describe("formDatasets - pak-geodata@0.12.2 institutions, branches, and multi-alias search", () => {
  it("loads schools, colleges, and universities from pak-geodata/institutions", () => {
    expect(INSTITUTION_ENTRIES.length).toBeGreaterThanOrEqual(428);
    const categories = new Set(INSTITUTION_ENTRIES.map((e) => e.category));
    expect(categories).toEqual(new Set(["school", "college", "university"]));

    expect(findInstitutionByLabel("Beaconhouse School System")?.category).toBe("school");
    expect(findInstitutionByLabel("American Lycetuff")?.category).toBe("school");
    expect(findInstitutionByLabel("Beaconhouse College Programme")?.category).toBe("college");
    expect(findInstitutionByLabel("Beaconhouse International College")?.category).toBe("college");
    expect(findInstitutionByLabel("Lahore University of Management Sciences")?.category).toBe("university");
    expect(findInstitutionByLabel("University of Engineering and Technology, Lahore")?.category).toBe("university");
    expect(findInstitutionByLabel("Aga Khan University")?.category).toBe("university");
    expect(findInstitutionByLabel("Sindh Madressatul Islam University")?.category).toBe("university");
    expect(findInstitutionByLabel("Jinnah University for Women")?.category).toBe("university");
    expect(findInstitutionByLabel("Ziauddin University")?.category).toBe("university");
    expect(findInstitutionByLabel("Lahore College for Women University")?.category).toBe("university");
    expect(findInstitutionByLabel("University of Home Economics, Lahore")?.category).toBe("university");
    expect(findInstitutionByLabel("Karachi School of Business & Leadership")?.category).toBe("university");
  });

  it("exposes branches (with aliases) for multi-branch schools, colleges, and universities", () => {
    const bssBranches = getInstitutionBranches("Beaconhouse School System");
    expect(bssBranches.length).toBeGreaterThanOrEqual(45);
    expect(bssBranches.some((b) => b.label === "Johar Town Campus, Lahore")).toBe(true);
    expect(bssBranches.some((b) => b.label === "Liberty Campus, Lahore")).toBe(true);

    const tcsBranches = getInstitutionBranches("The City School");
    const paf = tcsBranches.find((b) => b.label === "PAF Campus, Karachi");
    expect(paf).toBeDefined();
    expect(paf?.aliases).toContain("PAF Chapter");
    // Searching branches by alias (e.g. "PAF Chapter") resolves PAF Campus, Karachi
    const pafMatches = searchSimilarItems("PAF Chapter", tcsBranches);
    expect(pafMatches[0]?.label).toBe("PAF Campus, Karachi");

    const lgsBranches = getInstitutionBranches("Lahore Grammar School");
    expect(lgsBranches.some((b) => b.label === "55 Main Gulberg, Lahore")).toBe(true);
    expect(lgsBranches.some((b) => b.label === "Shahjamal Campus, Lahore")).toBe(true);

    const bcpBranches = getInstitutionBranches("Beaconhouse College Programme");
    expect(bcpBranches.some((b) => b.label === "Gulberg Campus, Lahore")).toBe(true);
    expect(bcpBranches.some((b) => b.label === "Liberty Campus, Lahore")).toBe(true);

    const rootsIvyBranches = getInstitutionBranches("Roots IVY International");
    expect(rootsIvyBranches.some((b) => b.label === "ICMS DHA Rahbar Campus, Lahore")).toBe(true);

    const nustBranches = getInstitutionBranches("National University of Sciences and Technology");
    expect(nustBranches.some((b) => b.label === "H-12 Main Campus, Islamabad")).toBe(true);
    expect(nustBranches.some((b) => b.label === "Military College of Engineering (MCE), Risalpur")).toBe(true);

    const riphahBranches = getInstitutionBranches("Riphah International University");
    expect(riphahBranches.some((b) => b.label === "Sahiwal Campus")).toBe(true);

    const smiuBranches = getInstitutionBranches("Sindh Madressatul Islam University");
    expect(smiuBranches.length).toBeGreaterThanOrEqual(2);

    expect(getInstitutionBranches("Lahore University of Management Sciences")).toEqual([]);
  });

  it("matches institutions via multiple aliases, acronyms, branch aliases, and spelling typos", () => {
    // Acronym / alias lookups
    expect(searchInstitutionItems("smiu")[0]?.label).toBe("Sindh Madressatul Islam University");
    expect(searchInstitutionItems("SMIU")[0]?.label).toBe("Sindh Madressatul Islam University");
    expect(searchInstitutionItems("LUMS")[0]?.label).toBe("Lahore University of Management Sciences");
    expect(searchInstitutionItems("FAST")[0]?.label).toBe(
      "National University of Computer and Emerging Sciences",
    );
    expect(searchInstitutionItems("FAST-NUCES")[0]?.label).toBe(
      "National University of Computer and Emerging Sciences",
    );
    expect(searchInstitutionItems("LCWU")[0]?.label).toBe("Lahore College for Women University");
    expect(searchInstitutionItems("Lahore College of Women")[0]?.label).toBe(
      "Lahore College for Women University",
    );
    expect(searchInstitutionItems("UHE")[0]?.label).toBe("University of Home Economics, Lahore");
    expect(searchInstitutionItems("University of Home Economics")[0]?.label).toBe(
      "University of Home Economics, Lahore",
    );
    expect(searchInstitutionItems("LGS")[0]?.label).toBe("Lahore Grammar School");
    expect(searchInstitutionItems("BSS")[0]?.label).toBe("Beaconhouse School System");
    expect(searchInstitutionItems("BCP")[0]?.label).toBe("Beaconhouse College Programme");
    expect(searchInstitutionItems("TCS")[0]?.label).toBe("The City School");
    expect(searchInstitutionItems("BULC")[0]?.label).toBe("Bahria University");

    // Branch alias lookup resolves parent institution
    expect(searchInstitutionItems("PAF Chapter")[0]?.label).toBe("The City School");

    // Multi-word spelling typos resolve natively via pak-geodata@0.12.2
    expect(searchInstitutionItems("sindh madarsatui islam university")[0]?.label).toBe(
      "Sindh Madressatul Islam University",
    );
    expect(searchInstitutionItems("lahor gramar")[0]?.label).toBe("Lahore Grammar School");
    expect(
      searchInstitutionItems("beconhouse gulberg").some(
        (i) => i.label === "Beaconhouse School System" || i.label === "Beaconhouse College Programme",
      ),
    ).toBe(true);
  });

  it("formats institution and optional branch for display", () => {
    expect(formatInstitutionDisplay("Beaconhouse School System", "Johar Town Campus, Lahore")).toBe(
      "Beaconhouse School System — Johar Town Campus, Lahore",
    );
    expect(formatInstitutionDisplay("LUMS", null)).toBe("LUMS");
    expect(formatInstitutionDisplay("LUMS", "")).toBe("LUMS");
  });

  it("returns empty array when query is blank", () => {
    expect(searchSimilarItems("", CITIES)).toEqual([]);
    expect(searchSimilarItems("   ", INSTITUTIONS)).toEqual([]);
    expect(searchInstitutionItems("   ")).toEqual([]);
  });
});
