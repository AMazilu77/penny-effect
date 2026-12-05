import { beforeEach, describe, expect, it, vi } from "vitest";

// Admin permission and rule checks for the location form and verification
// (D-028). No database or Next.js runtime: requireAdminPage and Prisma are spies.
const mocks = vi.hoisted(() => ({
  requireAdminPage: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
  findUnique: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  checkCanReceiveLive: vi.fn(),
  findIrsRecords: vi.fn(),
}));
vi.mock("@/lib/admin", () => ({ requireAdminPage: mocks.requireAdminPage }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/everyorg/live", () => ({ checkCanReceiveLive: mocks.checkCanReceiveLive, getManyOrgDetails: vi.fn() }));
vi.mock("@/lib/irs/eo-bmf", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/irs/eo-bmf")>()),
  findIrsRecords: mocks.findIrsRecords,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { organization: { findUnique: mocks.findUnique, update: mocks.update, updateMany: mocks.updateMany } },
}));

import { IrsError } from "@/lib/irs/eo-bmf";
import { allowIrsAddress, fillFromIrsRecord, saveLocation, verifyOrganization } from "./actions";

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const NOT_ADMIN = new Error("NEXT_NOT_FOUND");
const location = {
  organizationId: "org1",
  locationCity: "West Palm Beach",
  locationState: "FL",
  locationZip: "33407",
  locationCounty: "Palm Beach",
  serviceArea: "LOCAL",
  acceptsVolunteers: "on",
  volunteerUrl: "https://thelordsplace.org/make-a-difference/volunteer/",
};

describe("saveLocation / allowIrsAddress", () => {
  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockClear();
    mocks.requireAdminPage.mockReset();
    mocks.requireAdminPage.mockResolvedValue({ userId: "admin-1" });
    mocks.findUnique.mockResolvedValue({ locationCity: "West Palm Beach", locationState: "FL", locationZip: "33407", locationManual: false });
    mocks.updateMany.mockResolvedValue({ count: 1 });
  });

  it("a non-admin can't change an organization's location or volunteering", async () => {
    mocks.requireAdminPage.mockRejectedValue(NOT_ADMIN);
    await expect(saveLocation(form(location))).rejects.toBe(NOT_ADMIN);
    await expect(allowIrsAddress(form({ organizationId: "org1" }))).rejects.toBe(NOT_ADMIN);
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("an admin saves county, service area and volunteering", async () => {
    await expect(saveLocation(form(location))).rejects.toThrow("notice=location");
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "org1" },
      data: {
        locationCity: "West Palm Beach",
        locationState: "FL",
        locationZip: "33407",
        locationCounty: "Palm Beach",
        locationManual: false,
        serviceArea: "LOCAL",
        acceptsVolunteers: true,
        volunteerUrl: "https://thelordsplace.org/make-a-difference/volunteer/",
      },
      select: { id: true },
    });
  });

  it("refuses an unsafe volunteer link without saving", async () => {
    await expect(saveLocation(form({ ...location, volunteerUrl: "javascript:alert(1)" }))).rejects.toThrow("error=location-invalid");
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("verifyOrganization", () => {
  const ready = { ein: "592240502", everyOrgId: "x", status: "ACTIVE" };
  const note = { organizationId: "org1", verificationNote: "IRS listed, not revoked; 990 for 2024 on ProPublica; EIN in website footer." };

  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockClear();
    mocks.requireAdminPage.mockReset();
    mocks.requireAdminPage.mockResolvedValue({ userId: "admin-1" });
    mocks.checkCanReceiveLive.mockResolvedValue("yes");
  });

  it("a non-admin can't verify", async () => {
    mocks.requireAdminPage.mockRejectedValue(NOT_ADMIN);
    await expect(verifyOrganization(form(note))).rejects.toBe(NOT_ADMIN);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("needs a service area first: an EIN alone isn't enough", async () => {
    mocks.findUnique.mockResolvedValue({ ...ready, serviceArea: null });
    await expect(verifyOrganization(form(note))).rejects.toThrow("error=no-service-area");
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("verifies once the service area is set", async () => {
    mocks.findUnique.mockResolvedValue({ ...ready, serviceArea: "LOCAL" });
    await expect(verifyOrganization(form(note))).rejects.toThrow("notice=verified");
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ verifiedById: "admin-1" }) }));
  });
});

describe("verifyOrganization asks Every.org live whether it can receive donations", () => {
  const ready = { ein: "592240502", everyOrgId: "x", status: "ACTIVE", serviceArea: "LOCAL" };
  const note = { organizationId: "org1", verificationNote: "IRS listed, not revoked; 990 for 2024 on ProPublica; EIN in website footer." };

  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockReset();
    mocks.requireAdminPage.mockResolvedValue({ userId: "admin-1" });
    mocks.findUnique.mockResolvedValue(ready);
  });

  it("checks with the stored Every.org id and EIN", async () => {
    mocks.checkCanReceiveLive.mockResolvedValue("yes");
    await expect(verifyOrganization(form(note))).rejects.toThrow("notice=verified");
    expect(mocks.checkCanReceiveLive).toHaveBeenCalledWith("x", "592240502");
  });

  it("refuses when Every.org says it can't receive donations", async () => {
    mocks.checkCanReceiveLive.mockResolvedValue("no");
    await expect(verifyOrganization(form(note))).rejects.toThrow("error=not-disbursable");
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("refuses (try again) when Every.org can't be reached", async () => {
    mocks.checkCanReceiveLive.mockResolvedValue("unknown");
    await expect(verifyOrganization(form(note))).rejects.toThrow("error=everyorg-failed");
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("fillFromIrsRecord", () => {
  const record = {
    ein: "590624448",
    legalName: "PEGGY ADAMS ANIMAL RESCUE LEAGUE OF THE PALM BEACHES INC",
    city: "West Palm Beach",
    state: "FL",
    zip: "33409",
    subsection: "03",
  };

  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockReset();
    mocks.requireAdminPage.mockResolvedValue({ userId: "admin-1" });
    mocks.findUnique.mockResolvedValue({ ein: "590624448", locationManual: false });
  });

  it("a non-admin can't use it", async () => {
    mocks.requireAdminPage.mockRejectedValue(NOT_ADMIN);
    await expect(fillFromIrsRecord(form({ organizationId: "org1", state: "FL" }))).rejects.toBe(NOT_ADMIN);
    expect(mocks.findIrsRecords).not.toHaveBeenCalled();
  });

  it("refuses a value that isn't a state, without downloading anything", async () => {
    await expect(fillFromIrsRecord(form({ organizationId: "org1", state: "eo1" }))).rejects.toThrow("error=irs-invalid");
    expect(mocks.findIrsRecords).not.toHaveBeenCalled();
  });

  it("stores the IRS name and address", async () => {
    mocks.findIrsRecords.mockResolvedValue(new Map([["590624448", record]]));
    await expect(fillFromIrsRecord(form({ organizationId: "org1", state: "Florida" }))).rejects.toThrow("notice=irs-filled");
    expect(mocks.findIrsRecords).toHaveBeenCalledWith("FL", ["590624448"]);
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "org1" },
      data: expect.objectContaining({
        name: "Peggy Adams Animal Rescue League of the Palm Beaches Inc",
        locationCity: "West Palm Beach",
        locationState: "FL",
        locationZip: "33409",
        irsCheckedAt: expect.any(Date),
      }),
      select: { id: true },
    });
  });

  it("keeps an address entered by hand", async () => {
    mocks.findUnique.mockResolvedValue({ ein: "590624448", locationManual: true });
    mocks.findIrsRecords.mockResolvedValue(new Map([["590624448", record]]));
    await expect(fillFromIrsRecord(form({ organizationId: "org1", state: "FL" }))).rejects.toThrow("notice=irs-filled-name");
    const data = mocks.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("locationCity");
  });

  it("says so when the EIN isn't in that state's file, or the file can't be read", async () => {
    mocks.findIrsRecords.mockResolvedValue(new Map());
    await expect(fillFromIrsRecord(form({ organizationId: "org1", state: "FL" }))).rejects.toThrow("error=irs-not-found");
    mocks.findIrsRecords.mockRejectedValue(new IrsError("down"));
    await expect(fillFromIrsRecord(form({ organizationId: "org1", state: "FL" }))).rejects.toThrow("error=irs-failed");
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
