import { beforeEach, describe, expect, it, vi } from "vitest";

// Admin permission and rule checks for the location form and verification
// (D-028). No database or Next.js runtime: requirePermission and Prisma are spies.
const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
  findUnique: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  checkCanReceiveLive: vi.fn(),
  findIrsRecords: vi.fn(),
  auditCreate: vi.fn(),
  newsDeleteMany: vi.fn(),
  orgDelete: vi.fn(),
}));
vi.mock("@/lib/admin", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/everyorg/live", () => ({ checkCanReceiveLive: mocks.checkCanReceiveLive, getManyOrgDetails: vi.fn() }));
vi.mock("@/lib/irs/eo-bmf", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/irs/eo-bmf")>()),
  findIrsRecords: mocks.findIrsRecords,
}));
vi.mock("@/lib/prisma", () => {
  const client = {
    organization: { findUnique: mocks.findUnique, update: mocks.update, updateMany: mocks.updateMany, delete: mocks.orgDelete },
    newsItem: { deleteMany: mocks.newsDeleteMany },
    auditLog: { create: mocks.auditCreate },
    // Batch form: the calls were already made; interactive form: run with the same client.
    $transaction: (arg: unknown) => (Array.isArray(arg) ? Promise.all(arg) : (arg as (tx: unknown) => unknown)(client)),
  };
  return { prisma: client };
});

import { IrsError } from "@/lib/irs/eo-bmf";
import { can, type Action, type Role } from "@/lib/permissions";
import { allowIrsAddress, deleteOrganization, fillFromIrsRecord, saveLocation, unverifyOrganization, verifyOrganization } from "./actions";

/** requirePermission as the real one decides it, for a user with `role` (throws like notFound()). */
function actAs(role: Role) {
  mocks.requirePermission.mockImplementation(async (action: Action) => {
    if (!can({ id: "staff-1", role, disabled: false }, action)) throw new Error("NEXT_NOT_FOUND");
    return { userId: "staff-1", role, name: "Ada", email: "ada@example.test" };
  });
}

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
    mocks.requirePermission.mockReset();
    mocks.requirePermission.mockResolvedValue({ userId: "admin-1", role: "ADMIN", name: "Ada", email: "ada@example.test" });
    mocks.findUnique.mockResolvedValue({ locationCity: "West Palm Beach", locationState: "FL", locationZip: "33407", locationManual: false });
    mocks.updateMany.mockResolvedValue({ count: 1 });
  });

  it("a non-admin can't change an organization's location or volunteering", async () => {
    mocks.requirePermission.mockRejectedValue(NOT_ADMIN);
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
    mocks.requirePermission.mockReset();
    mocks.requirePermission.mockResolvedValue({ userId: "admin-1", role: "ADMIN", name: "Ada", email: "ada@example.test" });
    mocks.checkCanReceiveLive.mockResolvedValue("yes");
  });

  it("a non-admin can't verify", async () => {
    mocks.requirePermission.mockRejectedValue(NOT_ADMIN);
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
    mocks.requirePermission.mockResolvedValue({ userId: "admin-1", role: "ADMIN", name: "Ada", email: "ada@example.test" });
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
    mocks.requirePermission.mockResolvedValue({ userId: "admin-1", role: "ADMIN", name: "Ada", email: "ada@example.test" });
    mocks.findUnique.mockResolvedValue({ ein: "590624448", locationManual: false });
  });

  it("a non-admin can't use it", async () => {
    mocks.requirePermission.mockRejectedValue(NOT_ADMIN);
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

describe("verification is audited", () => {
  const note = { organizationId: "org1", verificationNote: "IRS listed, not revoked; 990 for 2024 on ProPublica; EIN in website footer." };
  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockReset();
    actAs("ADMIN");
    mocks.checkCanReceiveLive.mockResolvedValue("yes");
    mocks.updateMany.mockResolvedValue({ count: 1 });
  });

  it("verifying asks for org.verify and records who, what and the note", async () => {
    mocks.findUnique.mockResolvedValue({ ein: "592240502", everyOrgId: "x", status: "ACTIVE", serviceArea: "LOCAL", name: "The Lord's Place" });
    await expect(verifyOrganization(form(note))).rejects.toThrow("notice=verified");
    expect(mocks.requirePermission).toHaveBeenCalledWith("org.verify");
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: "staff-1",
        actorLabel: "Ada <ada@example.test>",
        action: "org.verified",
        targetType: "organization",
        targetId: "org1",
        targetLabel: "The Lord's Place",
        details: { ein: "592240502", note: note.verificationNote },
      }),
    });
  });

  it("removing a verification is recorded too", async () => {
    mocks.findUnique.mockResolvedValue({ name: "The Lord's Place", ein: "592240502", verifiedAt: new Date() });
    await expect(unverifyOrganization(form({ organizationId: "org1" }))).rejects.toThrow("notice=unverified");
    expect(mocks.auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "org.unverified", targetId: "org1" }) });
  });

  it("a regular user can't verify or unverify, and nothing is recorded", async () => {
    actAs("USER");
    await expect(verifyOrganization(form(note))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(unverifyOrganization(form({ organizationId: "org1" }))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });
});

describe("deleteOrganization (OWNER only)", () => {
  const confirmed = { organizationId: "org1", confirmation: "delete this organization" };
  const org = (donations: number) => ({ name: "Test Org", ein: "123456789", _count: { donations, newsItems: 2, followers: 3 } });
  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockReset();
    actAs("OWNER");
  });

  it("an ADMIN can't delete an organization; nothing is touched", async () => {
    actAs("ADMIN");
    await expect(deleteOrganization(form(confirmed))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.orgDelete).not.toHaveBeenCalled();
  });

  it("needs the typed confirmation", async () => {
    await expect(deleteOrganization(form({ organizationId: "org1", confirmation: "yes" }))).rejects.toThrow("error=org-confirm");
    expect(mocks.orgDelete).not.toHaveBeenCalled();
  });

  it("refuses an organization with donations (kept for accounting)", async () => {
    mocks.findUnique.mockResolvedValue(org(1));
    await expect(deleteOrganization(form(confirmed))).rejects.toThrow("error=org-has-donations");
    expect(mocks.orgDelete).not.toHaveBeenCalled();
    expect(mocks.newsDeleteMany).not.toHaveBeenCalled();
  });

  it("deletes one without donations, with its news, and records it", async () => {
    mocks.findUnique.mockResolvedValue(org(0));
    await expect(deleteOrganization(form(confirmed))).rejects.toThrow("notice=org-deleted");
    expect(mocks.newsDeleteMany).toHaveBeenCalledWith({ where: { organizationId: "org1" } });
    expect(mocks.orgDelete).toHaveBeenCalledWith({ where: { id: "org1" }, select: { id: true } });
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "org.deleted", targetLabel: "Test Org", details: { ein: "123456789", newsItems: 2, follows: 3 } }),
    });
  });
});
