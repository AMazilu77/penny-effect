// Rules for the admin organization tools (D-012). Kept free of database and
// network calls so they can be unit-tested; the Server Actions in
// src/app/admin/organizations/actions.ts apply them.
import { z } from "zod";
import type { EveryOrgNonprofit } from "@/lib/everyorg/parse";
import { stateCode } from "@/lib/us-address";
import { SERVICE_AREAS, normalizeCountyName, type ServiceAreaName } from "@/lib/area";
import { VERIFICATION_NOTE_MAX, VERIFICATION_NOTE_MIN } from "@/lib/verification-guide";

/**
 * The only Every.org data we store (Every.org's terms, 2026-12-01): its id,
 * slug and the EIN. Used when importing and when linking. Everything else
 * (name, description, logo, "can receive donations"...) is fetched when shown.
 */
export function everyOrgLinkFields(np: Pick<EveryOrgNonprofit, "everyOrgId" | "slug" | "ein">) {
  return { ein: np.ein, everyOrgId: np.everyOrgId, everyOrgSlug: np.slug };
}

/**
 * Re-linking an organization to a *different* registered nonprofit (another
 * EIN) means the earlier admin review no longer applies.
 */
export function linkClearsVerification(currentEin: string | null, newEin: string | null): boolean {
  return currentEin !== null && currentEin !== newEin;
}

type VerifiableOrg = {
  ein: string | null;
  everyOrgId: string | null;
  status: "ACTIVE" | "HIDDEN";
  serviceArea: ServiceAreaName | null;
};

export type VerifyBlocker = "no-everyorg" | "no-ein" | "not-disbursable" | "everyorg-failed" | "hidden" | "no-service-area";

/**
 * Why an admin can't verify this organization yet, or null if they can.
 * Users only ever see organizations that passed these (D-012).
 * `canReceive` is Every.org's live answer (never stored): "unknown" when
 * Every.org couldn't be asked, so the admin tries again.
 */
export function verifyBlocker(org: VerifiableOrg, canReceive: "yes" | "no" | "unknown"): VerifyBlocker | null {
  return verifyRequirements(org, canReceive).find((r) => r.state !== "done")?.blocker ?? null;
}

/** Where on the admin organization page each requirement is fixed (section ids). */
export type FixSection = "everyorg" | "who-it-serves" | "visibility";

export type VerifyRequirement = {
  label: string;
  /** "unknown": Every.org couldn't be asked just now, so reload and try again. */
  state: "done" | "missing" | "unknown";
  /** The blocker reported when this requirement isn't met. */
  blocker: VerifyBlocker;
  fix: FixSection;
};

/**
 * Everything verifying needs, in order, each marked done or not, so the admin
 * page can show the whole list at once instead of one problem at a time.
 * verifyBlocker() is the first requirement that isn't done.
 */
export function verifyRequirements(org: VerifiableOrg, canReceive: "yes" | "no" | "unknown"): VerifyRequirement[] {
  const linked = Boolean(org.everyOrgId);
  return [
    { label: "Linked to Every.org", state: linked ? "done" : "missing", blocker: "no-everyorg", fix: "everyorg" },
    { label: "Has an EIN (from Every.org)", state: org.ein ? "done" : "missing", blocker: "no-ein", fix: "everyorg" },
    {
      label: "Every.org says it can receive donations",
      state: !linked || !org.ein ? "missing" : canReceive === "yes" ? "done" : canReceive === "no" ? "missing" : "unknown",
      blocker: canReceive === "unknown" && linked && org.ein ? "everyorg-failed" : "not-disbursable",
      fix: "everyorg",
    },
    { label: "Active (not hidden)", state: org.status === "ACTIVE" ? "done" : "missing", blocker: "hidden", fix: "visibility" },
    // Discover separates local from national organizations, so an admin says which before it's listed (D-028).
    { label: "Who it serves is set", state: org.serviceArea ? "done" : "missing", blocker: "no-service-area", fix: "who-it-serves" },
  ];
}

// ---- Form input (FormData from the admin pages) ----

const id = z.string().trim().min(1).max(64);

export const orgIdForm = z.object({ organizationId: id });

/** Verifying needs a note saying what the admin checked (shown to other admins). */
export const verifyForm = z.object({
  organizationId: id,
  verificationNote: z.string().trim().min(VERIFICATION_NOTE_MIN).max(VERIFICATION_NOTE_MAX),
});

/** An Every.org slug, 9-digit EIN (dash allowed) or Every.org id. */
export const everyOrgRefForm = z.object({
  organizationId: id,
  everyOrgRef: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[A-Za-z0-9-]+$/),
});

export const importForm = z.object({
  everyOrgSlug: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[A-Za-z0-9-]+$/),
});

/** "Fill from IRS record": which state's IRS file to search. */
export const irsFillForm = z.object({
  organizationId: id,
  state: z
    .string()
    .trim()
    .transform((s, ctx) => stateCode(s) ?? (ctx.addIssue({ code: "custom", message: "state" }), z.NEVER)),
});

export const categoriesForm = z.object({
  organizationId: id,
  categoryIds: z.array(id).max(50),
});

// Location and volunteering (D-028), set by an admin on the organization's page.
const optional = (schema: z.ZodType<string>) => z.union([z.literal("").transform(() => null), schema]);
const CITY = /^[\p{L} .'-]{1,80}$/u;

export const locationForm = z
  .object({
    organizationId: id,
    locationCity: optional(z.string().trim().regex(CITY)).prefault(""),
    locationState: optional(
      z
        .string()
        .trim()
        .transform((s, ctx) => stateCode(s) ?? (ctx.addIssue({ code: "custom", message: "state" }), z.NEVER)),
    ).prefault(""),
    locationZip: optional(z.string().trim().regex(/^\d{5}$/)).prefault(""),
    locationCounty: optional(
      z
        .string()
        .trim()
        .regex(/^[\p{L} .'-]{1,60}$/u)
        .transform(normalizeCountyName)
        .refine((c) => c.length > 0),
    ).prefault(""),
    serviceArea: z.union([z.literal("").transform(() => null), z.enum(SERVICE_AREAS)]).prefault(""),
    acceptsVolunteers: z
      .literal("on")
      .optional()
      .transform((v) => v === "on"),
    volunteerUrl: optional(
      z
        .string()
        .trim()
        .max(500)
        .refine((u) => {
          try {
            const url = new URL(u);
            return url.protocol === "https:" || url.protocol === "http:";
          } catch {
            return false;
          }
        }),
    ).prefault(""),
  })
  // A city or county means nothing without its state.
  .refine((f) => f.locationState !== null || (f.locationCity === null && f.locationCounty === null));

export type LocationInput = z.infer<typeof locationForm>;

/**
 * The Organization update for the location form. If the admin changed the
 * city, state or ZIP from what's stored (usually the IRS record's), the
 * address is marked as entered by hand so "Fill from IRS record" keeps it.
 */
export function locationUpdate(
  input: LocationInput,
  current: { locationCity: string | null; locationState: string | null; locationZip: string | null; locationManual: boolean },
) {
  const changed =
    input.locationCity !== current.locationCity || input.locationState !== current.locationState || input.locationZip !== current.locationZip;
  return {
    locationCity: input.locationCity,
    locationState: input.locationState,
    locationZip: input.locationZip,
    locationCounty: input.locationCounty,
    locationManual: current.locationManual || changed,
    serviceArea: input.serviceArea,
    acceptsVolunteers: input.acceptsVolunteers,
    volunteerUrl: input.volunteerUrl,
  };
}

/** Reads a FormData into a plain object (repeated keys become arrays). */
export function formDataToObject(formData: FormData, arrayKeys: readonly string[] = []) {
  const result: Record<string, string | string[]> = {};
  for (const key of arrayKeys) result[key] = [];
  for (const [key, value] of formData.entries()) {
    if (typeof value !== "string") continue;
    if (arrayKeys.includes(key)) (result[key] as string[]).push(value);
    else result[key] = value;
  }
  return result;
}

// ---- Messages shown after an admin action (passed as ?notice= / ?error= codes) ----
// Shared by all admin pages (organizations, news, regions, users, settings).

export const NOTICES = {
  imported: "Imported: we stored Every.org's id, slug and EIN, and the name and address from the IRS record. Review it, pick categories, then verify.",
  "imported-no-irs":
    "Imported, but its IRS record wasn't found or the IRS file couldn't be read, so for now the name stored for it is its Every.org slug. Use Fill from IRS record below (choose the state), or enter the address by hand.",
  linked: "Linked to Every.org (we store its id, slug and EIN; the rest is shown live from Every.org).",
  "irs-filled": "Name and address filled from the IRS record.",
  "irs-filled-name": "Name filled from the IRS record. The address was entered by hand, so it was kept.",
  "linked-unverified": "Linked to a different nonprofit (new EIN), so verification was cleared. Review and verify again.",
  verified: "Verified, with your note. Donors see it as long as it stays active and can receive gifts.",
  unverified: "Verification removed.",
  hidden: "Hidden from users.",
  shown: "Active again (users see it only if it is also verified).",
  "moved-hidden": "Hidden from users. It's now in the Hidden tab.",
  "moved-shown": "Unhidden. It's back in Needs review, or in Live if it is verified.",
  categories: "Categories saved.",
  location: "Who it serves, location and volunteering saved.",
  "location-irs": "The address can come from the IRS record again. Press Fill from IRS record to fill it now.",
  "region-created": "Region created.",
  "region-saved": "Region saved.",
  "region-deleted": "Region deleted. Anyone who had it as My area now has no area set.",
  "cn-saved": "Charity Navigator rating saved, dated today.",
  "cn-removed": "Charity Navigator rating removed.",
  "news-posted": "News posted. It appears in the feed of everyone following this organization's categories.",
  "news-image-saved": "Image saved.",
  "news-image-removed": "Image removed. The feed shows the organization's cover image or a placeholder instead.",
  "news-edited": "News item saved.",
  "news-unpublished": "Unpublished: it's hidden from the feed and the organization's page. Publish it again any time.",
  "news-republished": "Published again.",
  "news-deleted": "News item deleted for good.",
  "org-deleted": "Organization deleted for good, with its news items and follows.",
  "role-changed": "Role changed. It takes effect on their next page load.",
  "role-changed-welcome-sent": "Role changed, and the welcome email was sent. They'll also see the welcome note on their first visit to the admin area.",
  "role-changed-welcome-off":
    "Role changed. Email isn't set up yet, so no welcome email was sent; they'll see the welcome note on their first visit to the admin area.",
  "role-changed-welcome-failed":
    "Role changed, but the welcome email couldn't be sent (details in the audit log). They'll still see the welcome note on their first visit to the admin area.",
  "role-changed-welcome-no-email": "Role changed. Their account has no email address, so no welcome email was sent.",
  "user-disabled": "Account disabled. They're signed out on their next page load and can't sign in again until re-enabled.",
  "user-enabled": "Account re-enabled. They can sign in again.",
  "user-deleted": "Account deleted for good. Their donations were kept for accounting, without their name.",
  "welcome-sent": "Welcome email sent.",
  "welcome-off": "Email isn't set up yet (see Settings), so nothing was sent.",
  "welcome-failed": "The welcome email couldn't be sent. The audit log has the reason.",
  "welcome-no-email": "This account has no email address.",
  "settings-saved": "Settings saved. New welcome emails and the welcome note use them from now on.",
} as const;

export const ERRORS = {
  invalid: "That request wasn't valid.",
  "not-found": "Organization not found.",
  "everyorg-not-found": "Every.org has no nonprofit with that slug, EIN or id.",
  "everyorg-failed": "Couldn't reach Every.org, or it sent something unexpected. Try again.",
  "everyorg-timeout": "Every.org took too long to answer about this nonprofit. Try again in a few minutes.",
  "irs-not-found": "That EIN isn't in the IRS file for the state you chose. Check the state (where the IRS has it registered), or enter the address by hand.",
  "irs-failed": "Couldn't read the IRS file just now. Try again in a minute.",
  "irs-invalid": "Choose a US state to search the IRS file for.",
  "already-imported": "That nonprofit is already in the directory.",
  "ein-taken": "Another organization in the directory already has that EIN, Every.org record or name.",
  "name-taken": "An organization with this name is already in the directory (shown here). If it's the same nonprofit, link it to Every.org below.",
  "no-everyorg": "Link it to Every.org first.",
  "no-ein": "Every.org has no EIN for it, so it can't be verified (D-012).",
  "not-disbursable": "Every.org says it can't receive donations right now (or now lists a different EIN for it), so it can't be verified.",
  hidden: "Make it active before verifying.",
  "no-service-area": "Set who it serves (local, regional, statewide or national) first.",
  "location-invalid": "Location not saved: check the state (a US state), city (letters only), 5-digit ZIP, county, and that the volunteer link is a full http(s):// address. A city or county needs a state.",
  "region-invalid": "Region not saved: it needs a name (3–60 characters) and at least one county, one per line, written like “Palm Beach, FL”.",
  "region-taken": "Another region already has that name or web address.",
  "region-not-found": "That region no longer exists.",
  "cn-invalid": "Rating not saved: the score must be a whole number from 0 to 100, stars (if shown) from 0 to 4, and the profile link must be this organization's Charity Navigator page (charitynavigator.org/ein/<its EIN>).",
  "note-required": `Write a verification note (${VERIFICATION_NOTE_MIN}–${VERIFICATION_NOTE_MAX} characters) saying what you checked, e.g. "IRS status current; 990 for 2024 on ProPublica; EIN in website footer".`,
  "news-invalid": "That news request wasn't valid. Reload the page and try again.",
  "news-org": "News can only be posted for an organization that is active and verified.",
  "news-not-found": "That news item no longer exists.",
  "news-image-invalid": "Image not saved: it needs a full https:// image link and a description of 5–200 characters.",
  "news-edit-invalid":
    "Not saved: the title needs 3–200 characters, the summary 10–2,000, and the source a full https:// link.",
  "news-confirm": "Not deleted: type “delete this news item” to confirm.",
  "org-confirm": "Not deleted: type “delete this organization” to confirm.",
  "org-has-donations":
    "This organization has donations on record, so it can't be deleted (they're kept for accounting). Hide it instead.",
  "user-invalid": "That request wasn't valid.",
  "user-not-found": "That account no longer exists.",
  "user-not-allowed": "Only an owner can do that.",
  "user-self": "You can't change your own role, disable or delete your own account. Ask another owner.",
  "user-no-change": "Nothing to change: the account is already like that.",
  "user-last-owner": "There must always be at least one active owner, so this can't be done. Make someone else an owner first.",
  "user-owner-confirm": "To make someone an owner, tick the box confirming they get full control, including over your account.",
  "user-confirm": "Not deleted: type “delete this user” to confirm.",
  "welcome-not-staff": "Welcome emails are only for admins and owners.",
  "settings-invalid": "Not saved: write at least one item, at most 1,500 characters in all.",
} as const;

export type NoticeCode = keyof typeof NOTICES;
export type ErrorCode = keyof typeof ERRORS;

/** The message for a ?notice= or ?error= value, or null for anything unknown. */
export function messageFor(
  kind: "notice" | "error",
  code: string | string[] | undefined,
): string | null {
  if (typeof code !== "string") return null;
  const table: Record<string, string> = kind === "notice" ? NOTICES : ERRORS;
  return Object.hasOwn(table, code) ? table[code] : null;
}
