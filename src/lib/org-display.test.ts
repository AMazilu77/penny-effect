import { describe, expect, it } from "vitest";
import type { DetailsResult, EveryOrgDetails } from "@/lib/everyorg/details";
import { orgDisplay, orgImageUrl, type StoredOrgForDisplay } from "./org-display";

const linked: StoredOrgForDisplay = { name: "GIVEDIRECTLY INC", ein: "271661997", everyOrgId: "gd-id" };

const details: EveryOrgDetails = {
  everyOrgId: "gd-id",
  slug: "givedirectly",
  ein: "271661997",
  name: "GiveDirectly",
  description: "Cash to people living in poverty.",
  websiteUrl: "https://www.givedirectly.org/",
  logoUrl: "https://res.cloudinary.com/everydotorg/logo.png",
  coverImageUrl: "https://res.cloudinary.com/everydotorg/cover.jpg",
  profileUrl: "https://www.every.org/givedirectly",
  canReceiveDonations: true,
  causes: [],
  stateHint: "NY",
};
const ok = (changes: Partial<EveryOrgDetails> = {}): DetailsResult => ({ state: "ok", details: { ...details, ...changes } });

describe("orgDisplay", () => {
  it("shows Every.org's live name, description, website and images, and offers Give", () => {
    expect(orgDisplay(linked, ok())).toEqual({
      name: "GiveDirectly",
      description: "Cash to people living in poverty.",
      websiteUrl: "https://www.givedirectly.org/",
      hasLogo: true,
      hasCover: true,
      source: "everyorg",
      canGive: true,
    });
  });

  it("doesn't offer Give when Every.org says it can't receive donations", () => {
    const shown = orgDisplay(linked, ok({ canReceiveDonations: false }));
    expect(shown.source).toBe("everyorg");
    expect(shown.canGive).toBe(false);
  });

  it.each<[string, DetailsResult | undefined]>([
    ["Every.org is unavailable", { state: "unavailable" }],
    ["Every.org doesn't know it", { state: "not-found" }],
    ["nothing was fetched", undefined],
    ["Every.org now reports a different EIN", ok({ ein: "111111111" })],
  ])("falls back to our own name with details unavailable and no Give when %s", (_label, result) => {
    expect(orgDisplay(linked, result)).toEqual({
      name: "GIVEDIRECTLY INC",
      description: null,
      websiteUrl: null,
      hasLogo: false,
      hasCover: false,
      source: "unavailable",
      canGive: false,
    });
  });

  it("shows an admin-entered organization (no Every.org link) with its own details and no Give", () => {
    const own: StoredOrgForDisplay = {
      name: "Neighborhood Pantry",
      ein: null,
      everyOrgId: null,
      description: "Groceries for families on our street.",
      website: "https://pantry.example.org",
      logoUrl: null,
    };
    expect(orgDisplay(own, undefined)).toEqual({
      name: "Neighborhood Pantry",
      description: "Groceries for families on our street.",
      websiteUrl: "https://pantry.example.org/",
      hasLogo: false,
      hasCover: false,
      source: "own",
      canGive: false,
    });
  });

  it("never links an unsafe admin-entered website", () => {
    const own: StoredOrgForDisplay = { name: "X", ein: null, everyOrgId: null, website: "javascript:alert(1)" };
    expect(orgDisplay(own, undefined).websiteUrl).toBeNull();
  });
});

describe("orgImageUrl", () => {
  it("uses Every.org's live logo and cover for a linked organization", () => {
    expect(orgImageUrl(linked, ok(), "logo")).toBe(details.logoUrl);
    expect(orgImageUrl(linked, ok(), "cover")).toBe(details.coverImageUrl);
  });

  it("serves nothing when Every.org is unavailable or reports another EIN", () => {
    expect(orgImageUrl(linked, { state: "unavailable" }, "logo")).toBeNull();
    expect(orgImageUrl(linked, ok({ ein: "111111111" }), "logo")).toBeNull();
  });

  it("uses an admin-entered logo for an organization without an Every.org link", () => {
    const own: StoredOrgForDisplay = { name: "X", ein: null, everyOrgId: null, logoUrl: "https://example.org/logo.png" };
    expect(orgImageUrl(own, undefined, "logo")).toBe("https://example.org/logo.png");
    expect(orgImageUrl(own, undefined, "cover")).toBeNull();
  });
});
