import { describe, expect, it } from "vitest";
import givedirectly from "@/lib/everyorg/fixtures/nonprofit-givedirectly.json";
import { parseNonprofitResponse } from "@/lib/everyorg/parse";
import {
  categoriesForm,
  everyOrgLinkFields,
  everyOrgRefForm,
  formDataToObject,
  importForm,
  irsFillForm,
  linkClearsVerification,
  locationForm,
  locationUpdate,
  messageFor,
  verifyBlocker,
  verifyRequirements,
} from "@/lib/admin-orgs";

describe("everyOrgLinkFields", () => {
  it("stores only Every.org's id, slug and the EIN (Every.org's terms, 2026-12-01)", () => {
    expect(everyOrgLinkFields(parseNonprofitResponse(givedirectly))).toEqual({
      ein: "271661997",
      everyOrgId: "c1c38cb5-16d6-4aca-a949-83c8e7cc1b88",
      everyOrgSlug: "givedirectly",
    });
  });
});

describe("irsFillForm", () => {
  it("accepts a state code or name and rejects anything else", () => {
    expect(irsFillForm.parse({ organizationId: "o1", state: " fl " }).state).toBe("FL");
    expect(irsFillForm.parse({ organizationId: "o1", state: "New York" }).state).toBe("NY");
    expect(irsFillForm.safeParse({ organizationId: "o1", state: "../eo1" }).success).toBe(false);
    expect(irsFillForm.safeParse({ organizationId: "o1", state: "" }).success).toBe(false);
  });
});

describe("locationForm", () => {
  const base = { organizationId: "org1" };

  it("reads a full local entry: city, state (any form), ZIP, county without 'County', volunteers", () => {
    expect(
      locationForm.parse({
        ...base,
        locationCity: " West Palm Beach ",
        locationState: "florida",
        locationZip: "33407",
        locationCounty: "Palm Beach County",
        serviceArea: "LOCAL",
        acceptsVolunteers: "on",
        volunteerUrl: "https://thelordsplace.org/make-a-difference/volunteer/",
      }),
    ).toEqual({
      organizationId: "org1",
      locationCity: "West Palm Beach",
      locationState: "FL",
      locationZip: "33407",
      locationCounty: "Palm Beach",
      serviceArea: "LOCAL",
      acceptsVolunteers: true,
      volunteerUrl: "https://thelordsplace.org/make-a-difference/volunteer/",
    });
  });

  it("treats empty fields and an unticked box as not set", () => {
    expect(locationForm.parse({ ...base, locationCity: "", locationState: "", serviceArea: "" })).toEqual({
      organizationId: "org1",
      locationCity: null,
      locationState: null,
      locationZip: null,
      locationCounty: null,
      serviceArea: null,
      acceptsVolunteers: false,
      volunteerUrl: null,
    });
  });

  it("refuses bad values", () => {
    for (const bad of [
      { locationState: "ZZ" },
      { locationState: "FL", locationZip: "3340" },
      { locationState: "FL", locationCity: "<b>Miami</b>" },
      { locationState: "FL", serviceArea: "GALACTIC" },
      { volunteerUrl: "javascript:alert(1)" },
      { volunteerUrl: "not a url" },
      { acceptsVolunteers: "yes" },
      // A city or county needs a state.
      { locationCity: "Miami" },
      { locationCounty: "Broward" },
    ]) {
      expect(locationForm.safeParse({ ...base, ...bad }).success).toBe(false);
    }
  });
});

describe("locationUpdate", () => {
  const fromEveryOrg = { locationCity: "West Palm Beach", locationState: "FL", locationZip: "33407", locationManual: false };
  const input = {
    organizationId: "org1",
    locationCity: "West Palm Beach",
    locationState: "FL",
    locationZip: "33407",
    locationCounty: "Palm Beach",
    serviceArea: "LOCAL" as const,
    acceptsVolunteers: true,
    volunteerUrl: null,
  };

  it("adding only county, service area or volunteering keeps Every.org in charge of the address", () => {
    expect(locationUpdate(input, fromEveryOrg)).toMatchObject({ locationCounty: "Palm Beach", serviceArea: "LOCAL", locationManual: false });
  });

  it("changing the city, state or ZIP marks the address as entered by hand", () => {
    expect(locationUpdate({ ...input, locationCity: "Riviera Beach" }, fromEveryOrg).locationManual).toBe(true);
    expect(locationUpdate({ ...input, locationZip: "33409" }, fromEveryOrg).locationManual).toBe(true);
    expect(locationUpdate(input, { ...fromEveryOrg, locationManual: true }).locationManual).toBe(true);
  });
});

describe("linkClearsVerification", () => {
  it("clears only when the EIN changes from a known one", () => {
    expect(linkClearsVerification(null, "271661997")).toBe(false);
    expect(linkClearsVerification("271661997", "271661997")).toBe(false);
    expect(linkClearsVerification("271661997", "203069841")).toBe(true);
    expect(linkClearsVerification("271661997", null)).toBe(true);
  });
});

describe("verifyBlocker", () => {
  const ready = { ein: "271661997", everyOrgId: "x", status: "ACTIVE" as const, serviceArea: "LOCAL" as const };

  it("allows a linked, active organization with an EIN that Every.org says can receive donations (live)", () => {
    expect(verifyBlocker(ready, "yes")).toBeNull();
  });

  it("names the first missing requirement", () => {
    expect(verifyBlocker({ ...ready, everyOrgId: null }, "yes")).toBe("no-everyorg");
    expect(verifyBlocker({ ...ready, ein: null }, "yes")).toBe("no-ein");
    expect(verifyBlocker(ready, "no")).toBe("not-disbursable");
    expect(verifyBlocker({ ...ready, status: "HIDDEN" }, "yes")).toBe("hidden");
    expect(verifyBlocker({ ...ready, serviceArea: null }, "yes")).toBe("no-service-area");
  });

  it("asks the admin to try again when Every.org couldn't be asked", () => {
    expect(verifyBlocker(ready, "unknown")).toBe("everyorg-failed");
  });
});

describe("verifyRequirements", () => {
  const ready = { ein: "271661997", everyOrgId: "x", status: "ACTIVE" as const, serviceArea: "LOCAL" as const };
  const states = (org: typeof ready | Record<string, unknown>, canReceive: "yes" | "no" | "unknown") =>
    verifyRequirements(org as typeof ready, canReceive).map((r) => r.state);

  it("lists every requirement as done for a ready organization", () => {
    expect(states(ready, "yes")).toEqual(["done", "done", "done", "done", "done"]);
  });

  it("shows all the missing ones at once, not only the first", () => {
    expect(states({ ...ready, status: "HIDDEN", serviceArea: null }, "yes")).toEqual(["done", "done", "done", "missing", "missing"]);
    expect(states({ ...ready, everyOrgId: null, ein: null, serviceArea: null }, "no")).toEqual([
      "missing",
      "missing",
      "missing",
      "done",
      "missing",
    ]);
  });

  it("marks Every.org's answer unknown only when it could have been asked", () => {
    expect(states(ready, "unknown")[2]).toBe("unknown");
    expect(states({ ...ready, everyOrgId: null }, "unknown")[2]).toBe("missing");
  });

  it("points each requirement at the section that fixes it", () => {
    expect(verifyRequirements(ready, "yes").map((r) => r.fix)).toEqual(["everyorg", "everyorg", "everyorg", "visibility", "who-it-serves"]);
  });
});

describe("form schemas", () => {
  it("accepts Every.org slugs and EINs, rejects anything that could change the URL", () => {
    expect(everyOrgRefForm.safeParse({ organizationId: "o1", everyOrgRef: " 27-1661997 " }).success).toBe(true);
    expect(everyOrgRefForm.safeParse({ organizationId: "o1", everyOrgRef: "againstmalaria" }).success).toBe(true);
    for (const bad of ["", "../search/x", "a b", "x?y=1", "a/b"]) {
      expect(everyOrgRefForm.safeParse({ organizationId: "o1", everyOrgRef: bad }).success).toBe(false);
    }
    expect(importForm.safeParse({ everyOrgSlug: "hki" }).success).toBe(true);
    expect(importForm.safeParse({ everyOrgSlug: "hki/../x" }).success).toBe(false);
  });

  it("reads repeated checkbox values as a list, including none", () => {
    const fd = new FormData();
    fd.append("organizationId", "o1");
    expect(categoriesForm.parse(formDataToObject(fd, ["categoryIds"]))).toEqual({ organizationId: "o1", categoryIds: [] });
    fd.append("categoryIds", "c1");
    fd.append("categoryIds", "c2");
    expect(categoriesForm.parse(formDataToObject(fd, ["categoryIds"])).categoryIds).toEqual(["c1", "c2"]);
  });
});

describe("messageFor", () => {
  it("maps known codes and ignores anything else", () => {
    expect(messageFor("notice", "verified")).toMatch(/Verified/);
    expect(messageFor("error", "no-ein")).toMatch(/EIN/);
    expect(messageFor("error", "<script>")).toBeNull();
    expect(messageFor("error", "toString")).toBeNull();
    expect(messageFor("notice", ["verified"])).toBeNull();
    expect(messageFor("notice", undefined)).toBeNull();
  });
});
