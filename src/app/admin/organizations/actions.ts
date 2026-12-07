"use server";
// Server Actions for the admin organization tools. A Server Action is a
// server function that a <form action={...}> calls directly, so these pages
// need almost no client-side JavaScript. Each action is still a public POST
// endpoint under the hood, so every one of them:
//   1. checks its permission with the role in the database (requirePermission,
//      src/lib/permissions.ts),
//   2. validates its input with zod,
//   3. reports back by redirecting with a ?notice= or ?error= code that the
//      page turns into a fixed message (never echoing user input).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/admin";
import { auditActor, auditRow } from "@/lib/audit";
import { CONFIRM_PHRASES, confirmationMatches } from "@/lib/permissions";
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
  orgIdForm,
  verifyBlocker,
  verifyForm,
  type ErrorCode,
  type NoticeCode,
} from "@/lib/admin-orgs";
import { suggestCategorySlugs } from "@/lib/causes";
import { createEveryOrgClient, EveryOrgError, type EveryOrgNonprofit } from "@/lib/everyorg/client";
import { normalizeEin } from "@/lib/everyorg/parse";
import { checkCanReceiveLive, getManyOrgDetails } from "@/lib/everyorg/live";
import { findIrsRecords, IrsError, irsOrgFields, type IrsRecord } from "@/lib/irs/eo-bmf";
import { fillFromIrs } from "@/lib/irs/fill";
import { parseEveryOrgAddress } from "@/lib/us-address";
import { everyOrgKey } from "@/lib/org-display";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { manualRatingForm } from "@/lib/charity-navigator/rating";
import { orgTabHref, parseOrgSearch, parseOrgTab } from "@/lib/admin-org-tabs";

const LIST = "/admin/organizations";
const orgPath = (id: string) => `${LIST}/${encodeURIComponent(id)}`;

function done(path: string, notice: NoticeCode): never {
  revalidatePath("/admin", "layout");
  redirect(`${path}?notice=${notice}`);
}

function fail(path: string, error: ErrorCode): never {
  redirect(`${path}?error=${error}`);
}

/**
 * How long import and link wait for Every.org. Longer than the client's 10 s
 * default: an admin can wait, and some profiles (e.g. American Cancer
 * Society, 2026-12-06) take Every.org more than 10 s to return.
 */
const ADMIN_EVERYORG_TIMEOUT_MS = 25_000;

/**
 * Every.org's live record (not cached), or an error code. Never throws for
 * Every.org problems. Of what it returns we store only the id, slug and EIN
 * (Every.org's terms, 2026-12-01).
 */
async function fetchFromEveryOrg(ref: string): Promise<EveryOrgNonprofit | ErrorCode> {
  // A 9-digit EIN may be typed with a dash; Every.org wants plain digits.
  const lookup = normalizeEin(ref) ?? ref;
  try {
    const np = await createEveryOrgClient().getNonprofit(lookup, { timeoutMs: ADMIN_EVERYORG_TIMEOUT_MS });
    return np ?? "everyorg-not-found";
  } catch (error) {
    if (error instanceof EveryOrgError) return error.timedOut ? "everyorg-timeout" : "everyorg-failed";
    throw error;
  }
}

/**
 * A unique-constraint violation (P2002) on EIN or Every.org id/slug,
 * e.g. when two admins act at once. The common cases are checked up front
 * with clearer messages; this is the fallback.
 */
function uniqueViolation(error: unknown): ErrorCode | null {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" ? "ein-taken" : null;
}

/** Imports one nonprofit from Every.org as a new, unverified organization. */
export async function importOrganization(formData: FormData) {
  await requirePermission("org.edit");
  const input = importForm.safeParse(formDataToObject(formData));
  if (!input.success) fail(`${LIST}/import`, "invalid");

  const np = await fetchFromEveryOrg(input.data.everyOrgSlug);
  if (typeof np === "string") fail(`${LIST}/import`, np);

  const existing = await prisma.organization.findFirst({
    where: {
      OR: [{ everyOrgId: np.everyOrgId }, { everyOrgSlug: np.slug }, ...(np.ein ? [{ ein: np.ein }] : [])],
    },
    select: { id: true },
  });
  if (existing) fail(orgPath(existing.id), "already-imported");
  // Our stored name and address come from the IRS file. The state in
  // Every.org's address only says which state's file to search.
  const state = parseEveryOrgAddress(np.locationAddress)?.state ?? null;
  const irs = np.ein && state ? await irsRecordOrNull(state, np.ein) : null;

  // Names aren't unique in the database (the EIN is the identity), but two
  // organizations with the same display name would confuse donors.
  const irsFields = irs ? irsOrgFields(irs) : null;
  if (irsFields) {
    const sameName = await prisma.organization.findFirst({ where: { name: irsFields.name }, select: { id: true } });
    if (sameName) fail(orgPath(sameName.id), "name-taken");
  }

  // Suggested categories from Every.org causes (never Highest Impact). Used now, not stored.
  const slugs = suggestCategorySlugs(np.causes);
  const categories = await prisma.causeCategory.findMany({ where: { slug: { in: slugs } }, select: { id: true } });

  let createdId: string;
  try {
    const created = await prisma.organization.create({
      data: {
        // Without an IRS record, the slug stands in until an admin fills the name.
        name: np.slug,
        ...(irsFields ? { ...irsFields, irsCheckedAt: new Date() } : {}),
        ...everyOrgLinkFields(np),
        categories: { connect: categories },
      },
      select: { id: true },
    });
    createdId = created.id;
  } catch (error) {
    const code = uniqueViolation(error);
    if (code) fail(`${LIST}/import`, code);
    throw error;
  }
  done(orgPath(createdId), irs ? "imported" : "imported-no-irs");
}

/** One EIN's IRS record, or null when it isn't in that state's file or the file can't be read. */
async function irsRecordOrNull(state: string, ein: string): Promise<IrsRecord | null> {
  try {
    return (await findIrsRecords(state, [ein])).get(ein) ?? null;
  } catch (error) {
    if (error instanceof IrsError) return null;
    throw error;
  }
}

/**
 * Links an existing organization to an Every.org record (by slug, EIN or id).
 * Stores only Every.org's id, slug and the EIN.
 */
export async function linkOrganization(formData: FormData) {
  const staff = await requirePermission("org.edit");
  const input = everyOrgRefForm.safeParse(formDataToObject(formData));
  if (!input.success) {
    const id = formData.get("organizationId");
    fail(typeof id === "string" && id ? orgPath(id) : LIST, "invalid");
  }
  const { organizationId, everyOrgRef } = input.data;
  const path = orgPath(organizationId);

  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { ein: true, verifiedAt: true, name: true },
  });
  if (!org) fail(LIST, "not-found");

  const np = await fetchFromEveryOrg(everyOrgRef);
  if (typeof np === "string") fail(path, np);

  const clearVerification = org.verifiedAt !== null && linkClearsVerification(org.ein, np.ein);
  try {
    await prisma.$transaction([
      prisma.organization.update({
        where: { id: organizationId },
        data: {
          ...everyOrgLinkFields(np),
          ...(clearVerification ? { verifiedAt: null, verifiedById: null, verificationNote: null } : {}),
        },
        select: { id: true },
      }),
      ...(clearVerification
        ? [
            prisma.auditLog.create({
              data: auditRow({
                actor: auditActor(staff),
                action: "org.unverified",
                target: { type: "organization", id: organizationId, label: org.name },
                details: { reason: "linked to a different EIN", oldEin: org.ein, newEin: np.ein },
              }),
            }),
          ]
        : []),
    ]);
  } catch (error) {
    const code = uniqueViolation(error);
    if (code) fail(path, code);
    throw error;
  }
  done(path, clearVerification ? "linked-unverified" : "linked");
}

/** Marks an organization as reviewed by this admin, if it meets the rules. */
export async function verifyOrganization(formData: FormData) {
  const staff = await requirePermission("org.verify");
  const raw = formDataToObject(formData);
  const input = verifyForm.safeParse(raw);
  if (!input.success) {
    const idOnly = orgIdForm.safeParse(raw);
    fail(idOnly.success ? orgPath(idOnly.data.organizationId) : LIST, idOnly.success ? "note-required" : "invalid");
  }
  const path = orgPath(input.data.organizationId);

  const org = await prisma.organization.findUnique({
    where: { id: input.data.organizationId },
    select: { ein: true, everyOrgId: true, status: true, serviceArea: true, name: true },
  });
  if (!org) fail(LIST, "not-found");
  // Asked live: whether Every.org can send it gifts isn't stored.
  const canReceive = org.everyOrgId && org.ein ? await checkCanReceiveLive(org.everyOrgId, org.ein) : "no";
  const blocker = verifyBlocker(org, canReceive);
  if (blocker) fail(path, blocker);

  await prisma.$transaction([
    prisma.organization.update({
      where: { id: input.data.organizationId },
      data: { verifiedAt: new Date(), verifiedById: staff.userId, verificationNote: input.data.verificationNote },
      select: { id: true },
    }),
    prisma.auditLog.create({
      data: auditRow({
        actor: auditActor(staff),
        action: "org.verified",
        target: { type: "organization", id: input.data.organizationId, label: org.name },
        details: { ein: org.ein, note: input.data.verificationNote },
      }),
    }),
  ]);
  done(path, "verified");
}

export async function unverifyOrganization(formData: FormData) {
  const staff = await requirePermission("org.verify");
  const input = orgIdForm.safeParse(formDataToObject(formData));
  if (!input.success) fail(LIST, "invalid");
  const org = await prisma.organization.findUnique({
    where: { id: input.data.organizationId },
    select: { name: true, ein: true, verifiedAt: true },
  });
  if (!org) fail(LIST, "not-found");
  const [updated] = await prisma.$transaction([
    prisma.organization.updateMany({
      where: { id: input.data.organizationId },
      data: { verifiedAt: null, verifiedById: null, verificationNote: null },
    }),
    prisma.auditLog.create({
      data: auditRow({
        actor: auditActor(staff),
        action: "org.unverified",
        target: { type: "organization", id: input.data.organizationId, label: org.name },
        details: { ein: org.ein, wasVerified: org.verifiedAt !== null },
      }),
    }),
  ]);
  if (updated.count === 0) fail(LIST, "not-found");
  done(orgPath(input.data.organizationId), "unverified");
}

async function setStatus(formData: FormData, status: "ACTIVE" | "HIDDEN") {
  const staff = await requirePermission("org.edit");
  const input = orgIdForm.safeParse(formDataToObject(formData));
  if (!input.success) fail(LIST, "invalid");
  const org = await prisma.organization.findUnique({ where: { id: input.data.organizationId }, select: { name: true } });
  if (!org) fail(LIST, "not-found");
  const [updated] = await prisma.$transaction([
    prisma.organization.updateMany({
      where: { id: input.data.organizationId },
      data: { status },
    }),
    prisma.auditLog.create({
      data: auditRow({
        actor: auditActor(staff),
        action: status === "HIDDEN" ? "org.hidden" : "org.shown",
        target: { type: "organization", id: input.data.organizationId, label: org.name },
      }),
    }),
  ]);
  if (updated.count === 0) fail(LIST, "not-found");
  // From a row in the list: go back to the same tab and search (the org has
  // left that tab). The URL is rebuilt from parsed values, never echoed.
  if (formData.get("from") === "list") {
    const back = orgTabHref(parseOrgTab(formData.get("tab")), parseOrgSearch(formData.get("q")));
    revalidatePath("/admin", "layout");
    redirect(`${back}${back.includes("?") ? "&" : "?"}notice=${status === "HIDDEN" ? "moved-hidden" : "moved-shown"}`);
  }
  done(orgPath(input.data.organizationId), status === "HIDDEN" ? "hidden" : "shown");
}

/** Hides an organization from users. Never deletes: donation history stays intact. */
export async function hideOrganization(formData: FormData) {
  await setStatus(formData, "HIDDEN");
}

export async function showOrganization(formData: FormData) {
  await setStatus(formData, "ACTIVE");
}

/**
 * Deletes an organization for good (OWNER only, typed confirmation), with
 * its news items and follows. Refused when it has donations: those are kept
 * for accounting (D-012), so such an organization can only be hidden.
 */
export async function deleteOrganization(formData: FormData) {
  const staff = await requirePermission("org.delete");
  const raw = formDataToObject(formData);
  const input = orgIdForm.safeParse(raw);
  if (!input.success) fail(LIST, "invalid");
  const path = orgPath(input.data.organizationId);
  if (!confirmationMatches(raw.confirmation, CONFIRM_PHRASES.organization)) fail(path, "org-confirm");
  const id = input.data.organizationId;

  const outcome = await prisma.$transaction(async (tx) => {
    const org = await tx.organization.findUnique({
      where: { id },
      select: { name: true, ein: true, _count: { select: { donations: true, newsItems: true, followers: true } } },
    });
    if (!org) return "not-found" as const;
    if (org._count.donations > 0) return "org-has-donations" as const;
    // News items have no cascade; follows and category links do.
    await tx.newsItem.deleteMany({ where: { organizationId: id } });
    await tx.organization.delete({ where: { id }, select: { id: true } });
    await tx.auditLog.create({
      data: auditRow({
        actor: auditActor(staff),
        action: "org.deleted",
        target: { type: "organization", id, label: org.name },
        details: { ein: org.ein, newsItems: org._count.newsItems, follows: org._count.followers },
      }),
    });
    return "deleted" as const;
  });
  if (outcome === "not-found") fail(LIST, "not-found");
  if (outcome === "org-has-donations") fail(path, "org-has-donations");
  revalidatePath("/discover");
  revalidatePath("/feed");
  done(LIST, "org-deleted");
}

/** Replaces the organization's categories (including Highest Impact). */
export async function saveCategories(formData: FormData) {
  await requirePermission("org.edit");
  const input = categoriesForm.safeParse(formDataToObject(formData, ["categoryIds"]));
  if (!input.success) fail(LIST, "invalid");
  const { organizationId, categoryIds } = input.data;

  // Only real categories; unknown ids are ignored rather than failing the save.
  const [org, valid] = await Promise.all([
    prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } }),
    prisma.causeCategory.findMany({ where: { id: { in: categoryIds } }, select: { id: true } }),
  ]);
  if (!org) fail(LIST, "not-found");
  await prisma.organization.update({
    where: { id: organizationId },
    data: { categories: { set: valid } },
    select: { id: true },
  });
  done(orgPath(organizationId), "categories");
}

/**
 * Saves a Charity Navigator rating copied by an admin from the organization's
 * CN profile (D-016). The profile link is required and must be CN's page for
 * this organization's EIN. An API refresh later replaces it.
 */
export async function saveCharityNavigatorRating(formData: FormData) {
  await requirePermission("org.edit");
  const raw = formDataToObject(formData);
  const idOnly = orgIdForm.safeParse(raw);
  if (!idOnly.success) fail(LIST, "invalid");
  const path = orgPath(idOnly.data.organizationId);
  const org = await prisma.organization.findUnique({ where: { id: idOnly.data.organizationId }, select: { ein: true } });
  if (!org) fail(LIST, "not-found");
  if (!org.ein) fail(path, "no-ein");
  const input = manualRatingForm(org.ein).safeParse(raw);
  if (!input.success) fail(path, "cn-invalid");
  await prisma.organization.update({
    where: { id: idOnly.data.organizationId },
    data: {
      cnScore: input.data.cnScore,
      cnStars: input.data.cnStars,
      cnProfileUrl: input.data.cnProfileUrl,
      cnCheckedAt: new Date(),
      cnSource: "MANUAL",
    },
    select: { id: true },
  });
  done(path, "cn-saved");
}

/** Removes the Charity Navigator rating (e.g. entered by mistake). */
export async function removeCharityNavigatorRating(formData: FormData) {
  await requirePermission("org.edit");
  const input = orgIdForm.safeParse(formDataToObject(formData));
  if (!input.success) fail(LIST, "invalid");
  const updated = await prisma.organization.updateMany({
    where: { id: input.data.organizationId },
    data: { cnScore: null, cnStars: null, cnProfileUrl: null, cnCheckedAt: null, cnSource: null },
  });
  if (updated.count === 0) fail(LIST, "not-found");
  done(orgPath(input.data.organizationId), "cn-removed");
}

/**
 * Saves where the organization is (city, county, state, ZIP), who it serves,
 * and whether it takes volunteers (D-028). Changing the city, state or ZIP
 * keeps them when the IRS record is filled again (Organization.locationManual).
 */
export async function saveLocation(formData: FormData) {
  await requirePermission("org.edit");
  const raw = formDataToObject(formData);
  const idOnly = orgIdForm.safeParse(raw);
  if (!idOnly.success) fail(LIST, "invalid");
  const path = orgPath(idOnly.data.organizationId);
  const input = locationForm.safeParse(raw);
  if (!input.success) fail(path, "location-invalid");

  const org = await prisma.organization.findUnique({
    where: { id: input.data.organizationId },
    select: { locationCity: true, locationState: true, locationZip: true, locationManual: true },
  });
  if (!org) fail(LIST, "not-found");
  await prisma.organization.update({ where: { id: input.data.organizationId }, data: locationUpdate(input.data, org), select: { id: true } });
  revalidatePath("/discover");
  revalidatePath("/org/[slug]", "page");
  done(path, "location");
}

/** Lets the IRS record's address replace a hand-entered one again, the next time it's filled. */
export async function allowIrsAddress(formData: FormData) {
  await requirePermission("org.edit");
  const input = orgIdForm.safeParse(formDataToObject(formData));
  if (!input.success) fail(LIST, "invalid");
  const updated = await prisma.organization.updateMany({
    where: { id: input.data.organizationId },
    data: { locationManual: false },
  });
  if (updated.count === 0) fail(LIST, "not-found");
  done(orgPath(input.data.organizationId), "location-irs");
}

/**
 * Fills one organization's name and address (unless entered by hand) from
 * the IRS file of the state the admin picked.
 */
export async function fillFromIrsRecord(formData: FormData) {
  await requirePermission("org.edit");
  const raw = formDataToObject(formData);
  const idOnly = orgIdForm.safeParse(raw);
  if (!idOnly.success) fail(LIST, "invalid");
  const path = orgPath(idOnly.data.organizationId);
  const input = irsFillForm.safeParse(raw);
  if (!input.success) fail(path, "irs-invalid");

  const org = await prisma.organization.findUnique({
    where: { id: input.data.organizationId },
    select: { ein: true, locationManual: true },
  });
  if (!org) fail(LIST, "not-found");
  if (!org.ein) fail(path, "no-ein");
  let record: IrsRecord | undefined;
  try {
    record = (await findIrsRecords(input.data.state, [org.ein])).get(org.ein);
  } catch (error) {
    if (error instanceof IrsError) fail(path, "irs-failed");
    throw error;
  }
  if (!record) fail(path, "irs-not-found");
  await prisma.organization.update({
    where: { id: input.data.organizationId },
    data: { ...irsOrgFields(record, { keepLocation: org.locationManual }), irsCheckedAt: new Date() },
    select: { id: true },
  });
  revalidatePath("/discover");
  done(path, org.locationManual ? "irs-filled-name" : "irs-filled");
}

/**
 * Fills name and address from the IRS file for every Every.org-linked
 * organization not filled yet (after the switch away from storing Every.org
 * data). Which state's file: the stored state if an admin entered one, else
 * the state in Every.org's address. Reports counts; run again if some are left.
 */
export async function fillAllFromIrsRecords() {
  await requirePermission("org.edit");
  const orgs = await prisma.organization.findMany({
    where: { OR: [{ everyOrgId: { not: null } }, { everyOrgSlug: { not: null } }], ein: { not: null }, irsCheckedAt: null },
    orderBy: { createdAt: "asc" },
    take: 300,
    select: { id: true, ein: true, everyOrgId: true, everyOrgSlug: true, locationState: true, locationManual: true },
  });
  const hints = await getManyOrgDetails(orgs.filter((o) => !o.locationState).map(everyOrgKey));
  const candidates = orgs.flatMap((o) => {
    if (!o.ein) return [];
    const key = everyOrgKey(o);
    const live = key ? hints.get(key) : undefined;
    const hint = live?.state === "ok" && live.details.ein === o.ein ? live.details.stateHint : null;
    return [{ id: o.id, ein: o.ein, state: o.locationState ?? hint, locationManual: o.locationManual }];
  });
  const summary = await fillFromIrs({
    candidates,
    lookup: (state, eins) => findIrsRecords(state, eins),
    save: async (id, data) => {
      await prisma.organization.update({ where: { id }, data, select: { id: true } });
    },
  });
  revalidatePath("/admin", "layout");
  revalidatePath("/discover");
  const q = new URLSearchParams({
    irs: "1",
    filled: String(summary.filled),
    notFound: String(summary.notFound),
    noState: String(summary.noState),
    left: String(summary.left),
    failed: String(summary.failedStates.length),
  });
  redirect(`${LIST}?${q}`);
}
