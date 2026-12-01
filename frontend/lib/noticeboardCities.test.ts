import { describe, expect, it } from "vitest";
import {
  MULTIPLE_CITIES_LABEL,
  cardCityLabel,
  collectNoticeboardCities,
  driveCityDetailLabel,
  noticeboardDriveCities,
  noticeboardFilterCity,
} from "./noticeboardCities";

describe("noticeboardFilterCity", () => {
  it("uses the city field when the drive has a separate city", () => {
    expect(
      noticeboardFilterCity({
        city: "Karachi",
        location: "Karachi - The City School PAF Chapter",
      }),
    ).toBe("Karachi");
  });

  it("derives the city from a combined location when no separate city is stored", () => {
    expect(
      noticeboardFilterCity({
        city: null,
        location: "Karachi - The City School PAF Chapter",
      }),
    ).toBe("Karachi");
    expect(
      noticeboardFilterCity({
        city: "  ",
        location: "Lahore – Aitchison Chapter",
      }),
    ).toBe("Lahore");
  });

  it("derives the city when the city field itself is a City - Venue string", () => {
    expect(
      noticeboardFilterCity({
        city: "Lahore - Aitchison Chapter",
        location: "Lahore - Aitchison Chapter",
      }),
    ).toBe("Lahore");
  });

  it("derives the city before a middle-dot separator", () => {
    expect(
      noticeboardFilterCity({
        city: null,
        location: "Islamabad · F-9 Park",
      }),
    ).toBe("Islamabad");
  });

  it("does not treat Online as a city", () => {
    expect(noticeboardFilterCity({ city: null, location: "Online" })).toBeNull();
    expect(noticeboardFilterCity({ city: "Online", location: "Online" })).toBeNull();
  });

  it("keeps a plain city that contains no separator", () => {
    expect(noticeboardFilterCity({ city: "Rahim Yar Khan", location: null })).toBe(
      "Rahim Yar Khan",
    );
  });
});

describe("collectNoticeboardCities", () => {
  it("lists each city once and omits venue, chapter, and City - Venue strings", () => {
    const cities = collectNoticeboardCities([
      { city: "Karachi", location: "Karachi" },
      { city: "Karachi", location: "Karachi - The City School PAF Chapter" },
      { city: null, location: "Karachi - The City School PAF Chapter" },
      { city: "Lahore - Aitchison Chapter", location: "Lahore - Aitchison Chapter" },
      { city: "lahore", location: "Lahore · Model Town" },
      { city: "Multan", location: "Multan" },
      { city: "Multan", location: "The City School Multan Chapter" },
    ]);

    expect(cities.filter((city) => city.toLowerCase() === "karachi")).toEqual(["Karachi"]);
    expect(cities.filter((city) => city.toLowerCase() === "lahore")).toEqual(["Lahore"]);
    expect(cities.filter((city) => city.toLowerCase() === "multan")).toEqual(["Multan"]);
    expect(cities).not.toContain("Karachi - The City School PAF Chapter");
    expect(cities).not.toContain("Lahore - Aitchison Chapter");
    expect(cities).not.toContain("The City School Multan Chapter");
    expect(cities).toContain("Islamabad");
    expect(cities).toContain("Rawalpindi");
    expect(cities).toContain("Murree");
  });

  it("lists every city from a comma-separated drive without making the whole string one city", () => {
    const cities = collectNoticeboardCities([
      { city: "Lahore, Karachi, Islamabad", location: "Lahore, Karachi, Islamabad · Community Hall" },
    ]);

    expect(cities.filter((city) => city === "Lahore")).toEqual(["Lahore"]);
    expect(cities).toContain("Karachi");
    expect(cities).toContain("Islamabad");
    expect(cities).not.toContain("Lahore, Karachi, Islamabad");
    expect(cities).not.toContain("Community Hall");
  });
});

describe("noticeboardDriveCities", () => {
  it("splits a multi-city drive and still treats City - Venue as one city", () => {
    expect(noticeboardDriveCities({ city: "Lahore, Karachi", location: "Lahore, Karachi" })).toEqual([
      "Lahore",
      "Karachi",
    ]);
    expect(
      noticeboardDriveCities({
        city: "Karachi - The City School PAF Chapter",
        location: "Karachi - The City School PAF Chapter",
      }),
    ).toEqual(["Karachi"]);
    expect(cardCityLabel(["Lahore", "Karachi"])).toBe("Lahore, Karachi");
    expect(cardCityLabel(["Lahore", "Karachi", "Islamabad"])).toBe(MULTIPLE_CITIES_LABEL);
    expect(driveCityDetailLabel(1)).toBe("City");
    expect(driveCityDetailLabel(3)).toBe("Cities");
  });
});
