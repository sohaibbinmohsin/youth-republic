import { describe, it, expect } from "vitest";
import {
  searchSimilarItems,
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

describe("formDatasets - pak-geodata cities, provinces, and country", () => {
  it("loads all 79 verified cities and 7 provinces from pak-geodata", () => {
    expect(CITIES.length).toBe(79);
    expect(PAKISTAN_PROVINCES.length).toBe(7);
    expect(COUNTRIES).toEqual([{ id: "pk", label: "Pakistan" }]);
    expect(FIXED_COUNTRY).toBe("Pakistan");
  });

  it("resolves canonical cities and auto-derives provinces", () => {
    expect(findCanonicalCity("lahore")?.label).toBe("Lahore");
    expect(getProvinceForCity("Lahore")).toBe("Punjab");
    expect(getProvinceForCity("Karachi")).toBe("Sindh");
    expect(getProvinceForCity("Islamabad")).toBe("Islamabad Capital Territory");
    expect(getProvinceForCity("Peshawar")).toBe("Khyber Pakhtunkhwa");
    expect(getProvinceForCity("Quetta")).toBe("Balochistan");
    expect(getProvinceForCity("Muzaffarabad")).toBe("Azad Jammu and Kashmir");
    expect(getProvinceForCity("Gilgit")).toBe("Gilgit-Baltistan");

    expect(isCanonicalCity("Lahore")).toBe(true);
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
  });

  it("finds provinces by acronym or name", () => {
    const kpk = searchSimilarItems("KPK", PAKISTAN_PROVINCES);
    expect(kpk[0].label).toBe("Khyber Pakhtunkhwa");

    const punjab = searchSimilarItems("punj", PAKISTAN_PROVINCES);
    expect(punjab[0].label).toBe("Punjab");
  });
});

describe("formDatasets - diversified institutions & branches", () => {
  it("includes schools, colleges, and universities merged from partner list and major institutions", () => {
    const categories = new Set(INSTITUTION_ENTRIES.map((e) => e.category));
    expect(categories).toEqual(new Set(["school", "college", "university"]));

    expect(findInstitutionByLabel("Beaconhouse School System")?.category).toBe("school");
    expect(findInstitutionByLabel("Beaconhouse College Programme")?.category).toBe("college");
    expect(findInstitutionByLabel("Lahore University of Management Sciences (LUMS)")?.category).toBe("university");
    // Merged major universities from previous dataset & volunteer registrations remain available
    expect(findInstitutionByLabel("University of Engineering and Technology (UET)")?.category).toBe("university");
    expect(findInstitutionByLabel("Aga Khan University (AKU)")?.category).toBe("university");
    expect(findInstitutionByLabel("Sindh Madressatul Islam University (SMIU)")?.category).toBe("university");
    expect(findInstitutionByLabel("Jinnah University for Women")?.category).toBe("university");
    expect(findInstitutionByLabel("Ziauddin University")?.category).toBe("university");
  });

  it("exposes branches for multi-branch schools, colleges, and universities", () => {
    const bssBranches = getInstitutionBranches("Beaconhouse School System");
    expect(bssBranches.length).toBeGreaterThanOrEqual(80);
    expect(bssBranches.some((b) => b.label === "Johar Town Boys' Campus")).toBe(true);

    const tcsBranches = getInstitutionBranches("The City School");
    expect(tcsBranches.some((b) => b.label === "PAF Campus")).toBe(true);
    expect(tcsBranches.some((b) => b.label === "PAF Campus (A-Level)")).toBe(false);

    const lgsBranches = getInstitutionBranches("Lahore Grammar School");
    expect(lgsBranches.some((b) => b.label === "Gulberg Campus (55 Main)")).toBe(true);

    const bcpBranches = getInstitutionBranches("Beaconhouse College Programme");
    expect(bcpBranches.some((b) => b.label === "Gulberg Campus")).toBe(true);

    const nustBranches = getInstitutionBranches("National University of Sciences and Technology (NUST)");
    expect(nustBranches.some((b) => b.label === "H-12 Campus (Main Campus)")).toBe(true);

    expect(getInstitutionBranches("Lahore University of Management Sciences (LUMS)")).toEqual([]);
  });

  it("finds schools, colleges, and universities by abbreviation / alias", () => {
    const lums = searchSimilarItems("LUMS", INSTITUTIONS);
    expect(lums[0].label).toContain("Lahore University of Management Sciences");

    const fast = searchSimilarItems("FAST", INSTITUTIONS);
    expect(fast.some((i) => i.label.includes("FAST"))).toBe(true);

    const pu = searchSimilarItems("Punjab University", INSTITUTIONS);
    expect(pu[0].label).toBe("University of the Punjab (PU)");

    const lgs = searchSimilarItems("LGS", INSTITUTIONS);
    expect(lgs[0].label).toBe("Lahore Grammar School");

    const bss = searchSimilarItems("BSS", INSTITUTIONS);
    expect(bss[0].label).toBe("Beaconhouse School System");

    const bcp = searchSimilarItems("BCP", INSTITUTIONS);
    expect(bcp[0].label).toBe("Beaconhouse College Programme");
  });

  it("formats institution and optional branch for display", () => {
    expect(formatInstitutionDisplay("Beaconhouse School System", "Johar Town Boys' Campus")).toBe(
      "Beaconhouse School System — Johar Town Boys' Campus",
    );
    expect(formatInstitutionDisplay("LUMS", null)).toBe("LUMS");
    expect(formatInstitutionDisplay("LUMS", "")).toBe("LUMS");
  });

  it("returns empty array when query is blank", () => {
    expect(searchSimilarItems("", CITIES)).toEqual([]);
    expect(searchSimilarItems("   ", INSTITUTIONS)).toEqual([]);
  });
});
