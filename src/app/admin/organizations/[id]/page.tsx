// One organization: Every.org link, verification, visibility, categories.
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/admin";
import { can, CONFIRM_PHRASES } from "@/lib/permissions";
import { verifyRequirements, ERRORS } from "@/lib/admin-orgs";
import { safeExternalUrl } from "@/lib/feed";
import { SERVICE_AREAS, SERVICE_AREA_HELP, SERVICE_AREA_LABELS } from "@/lib/area";
import { stateName, stateOptions } from "@/lib/us-address";
import { canReceiveFrom } from "@/lib/everyorg/details";
import { getOrgDetails } from "@/lib/everyorg/live";
import { DETAILS_UNAVAILABLE, everyOrgKey, orgDisplay } from "@/lib/org-display";
import { prisma } from "@/lib/prisma";
import { Flash } from "../../Flash";
import { OrgBadges, OrgStatusExplained } from "../../badges";
import { Field } from "../../Field";
import { CharityNavigatorBadge } from "@/components/CharityNavigatorBadge";
import { LocalTime } from "@/components/ui/LocalTime";
import { cnProfileUrlFor } from "@/lib/charity-navigator/rating";
import { HIGHEST_IMPACT_RULE, HIGHEST_IMPACT_SLUG } from "@/lib/highest-impact";
import {
  GIVEWELL_TOP_CHARITIES_URL,
  VERIFICATION_NOTE_MAX,
  VERIFICATION_NOTE_MIN,
  verificationChecklist,
} from "@/lib/verification-guide";
import {
  hideOrganization,
  linkOrganization,
  removeCharityNavigatorRating,
  saveCharityNavigatorRating,
  saveCategories,
  saveLocation,
  showOrganization,
  allowIrsAddress,
  fillFromIrsRecord,
  unverifyOrganization,
  verifyOrganization,
  deleteOrganization,
} from "../actions";

// "Fill from IRS record" reads a whole IRS state file (Florida: ~19 MB).
export const maxDuration = 60;

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const field = "w-full rounded-control border bg-inset px-3 py-2 text-base text-fg";
const button =
  "inline-flex items-center justify-center gap-2 rounded-control border bg-card px-3 py-1.5 text-sm font-semibold text-fg hover:bg-inset disabled:cursor-not-allowed disabled:border-dashed disabled:bg-inset disabled:text-muted";

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    // scroll-mt keeps a section reached by its #id link clear of the sticky top bar.
    <section id={id} className="scroll-mt-20 space-y-3 rounded-card border bg-card p-(--space-card) shadow-sm">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** The request's time, for the "rating may be out of date" check (read outside rendering). */
function requestTime(): Date {
  return new Date();
}

export default async function AdminOrganizationPage({ params, searchParams }: Props) {
  const staff = await requirePermission("org.edit");
  const [{ id }, flash] = await Promise.all([params, searchParams]);
  const actor = { id: staff.userId, role: staff.role, disabled: false };

  const [org, categories, regionCounties] = await Promise.all([
    // Explicit columns (not `include`, which reads every column), so dropping
    // an unused column never breaks this page while an older deployment runs.
    prisma.organization.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        ein: true,
        everyOrgId: true,
        everyOrgSlug: true,
        description: true,
        website: true,
        logoUrl: true,
        status: true,
        verifiedAt: true,
        verificationNote: true,
        irsCheckedAt: true,
        locationCity: true,
        locationState: true,
        locationZip: true,
        locationCounty: true,
        locationManual: true,
        serviceArea: true,
        acceptsVolunteers: true,
        volunteerUrl: true,
        cnScore: true,
        cnStars: true,
        cnProfileUrl: true,
        cnCheckedAt: true,
        cnSource: true,
        categories: { select: { id: true } },
        verifiedBy: { select: { name: true, email: true } },
        _count: { select: { donations: true, newsItems: true, followers: true } },
      },
    }),
    prisma.causeCategory.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } }),
    // Counties already used by regions, suggested in the county box so spellings match.
    prisma.regionCounty.findMany({ distinct: ["state", "county"], select: { state: true, county: true }, orderBy: [{ state: "asc" }, { county: "asc" }] }),
  ]);
  if (!org) notFound();

  // Every.org's details, fetched now (cached up to EVERYORG_CACHE_SECONDS), never stored.
  const key = everyOrgKey(org);
  const live = key ? await getOrgDetails(key) : undefined;
  const shown = orgDisplay(org, live);
  const canReceive = live ? canReceiveFrom(live, org.ein) : "no";
  const einMismatch = live?.state === "ok" && org.ein !== null && live.details.ein !== org.ein;
  const requirements = verifyRequirements(org, canReceive);
  const blocker = requirements.find((r) => r.state !== "done")?.blocker ?? null;
  const now = requestTime();
  const website = shown.websiteUrl ?? safeExternalUrl(org.website);
  const checklist = verificationChecklist({ ein: org.ein, everyOrgSlug: org.everyOrgSlug, website });
  const irsState = org.locationState ?? (live?.state === "ok" ? live.details.stateHint : null) ?? "";
  const highestImpactId = categories.find((c) => c.slug === HIGHEST_IMPACT_SLUG)?.id;
  const selected = new Set(org.categories.map((c) => c.id));
  const hidden = <input type="hidden" name="organizationId" value={org.id} />;
  const inHighestImpact = highestImpactId !== undefined && selected.has(highestImpactId);

  return (
    <div className="space-y-4">
      <Link href="/admin/organizations" className="text-sm text-link underline">
        ← All organizations
      </Link>
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{org.name}</h1>
        <OrgBadges org={org} />
      </div>
      <OrgStatusExplained org={org} />
      <Flash params={flash} />

      <Section title="Details">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">Our name</dt>
          <dd>
            {org.name}
            <span className="text-muted"> (from the IRS record or an admin; shown to donors only when Every.org can&apos;t be reached)</span>
          </dd>
          {key && (
            <>
              <dt className="text-muted">Every.org name</dt>
              <dd>
                {live?.state === "ok" ? live.details.name : <span className="text-warn">{DETAILS_UNAVAILABLE}</span>}
                <span className="text-muted"> (live, not stored)</span>
              </dd>
            </>
          )}
          <dt className="text-muted">EIN</dt>
          <dd>
            {org.ein ?? "—"}
            {einMismatch && live?.state === "ok" && (
              <span className="text-warn">
                {" "}
                · Every.org now lists EIN {live.details.ein ?? "none"} for this profile: re-link it, or remove the verification. Give is off until
                this is resolved.
              </span>
            )}
          </dd>
          <dt className="text-muted">Every.org</dt>
          <dd>
            {org.everyOrgSlug ? (
              <a href={`https://www.every.org/${encodeURIComponent(org.everyOrgSlug)}`} target="_blank" rel="noopener noreferrer" className="text-link underline">
                {org.everyOrgSlug}
              </a>
            ) : (
              "not linked"
            )}
          </dd>
          <dt className="text-muted">Location</dt>
          <dd>
            {[org.locationCity, org.locationState].filter(Boolean).join(", ") || "unknown"}
            {org.locationZip && ` ${org.locationZip}`}
            {org.locationCounty && ` · ${org.locationCounty} County`}
            {org.locationManual ? (
              <span className="text-muted"> (entered by an admin; filling from the IRS record leaves it alone)</span>
            ) : (
              !org.locationCity && org.ein && <span className="text-muted"> (fill it from the IRS record below, or enter it by hand)</span>
            )}
          </dd>
          <dt className="text-muted">Serves</dt>
          <dd>{org.serviceArea ? SERVICE_AREA_LABELS[org.serviceArea] : <span className="text-warn">not set (needed to verify)</span>}</dd>
          <dt className="text-muted">Followers</dt>
          <dd>
            {org._count.followers}
            <span className="text-muted"> (admins only; never shown publicly for now)</span>
          </dd>
          <dt className="text-muted">Can receive donations</dt>
          <dd>
            {!key
              ? "no (not linked to Every.org)"
              : canReceive === "yes"
                ? "yes (Every.org, live)"
                : canReceive === "no"
                  ? "no (Every.org, live)"
                  : "unknown: Every.org didn't answer"}
          </dd>
          <dt className="text-muted">Website</dt>
          <dd className="break-all">
            {website ? (
              <a href={website} target="_blank" rel="noopener noreferrer" className="text-link underline">
                {website}
              </a>
            ) : (
              "—"
            )}
          </dd>
          <dt className="text-muted">IRS record</dt>
          <dd>{org.irsCheckedAt ? <>name and address filled <LocalTime value={org.irsCheckedAt} style="dateTime" /></> : "not filled yet"}</dd>
          <dt className="text-muted">History</dt>
          <dd>
            {org._count.donations} donations, {org._count.newsItems} news items
          </dd>
        </dl>
        {shown.description && <p className="text-sm text-fg">{shown.description}</p>}
        {key && (
          <p className="text-sm text-muted">
            Every.org&apos;s name, description, logo, website and whether it can receive donations are fetched from Every.org when shown
            (cached up to an hour) and never stored: Every.org&apos;s terms allow us to keep only its id, slug and EIN.
          </p>
        )}
      </Section>

      {org.ein && (
        <Section title="Name and address from the IRS record">
          <p className="text-sm text-muted">
            Our stored name and city, state and ZIP come from the IRS list of tax-exempt organizations (public, updated monthly), searched by
            EIN in one state&apos;s file. Choose the state where the IRS has it registered (usually where it&apos;s based). An address
            entered by hand below is kept; the name is always replaced.
          </p>
          <form action={fillFromIrsRecord} className="flex flex-wrap items-end gap-2">
            {hidden}
            <Field id="irsState" label="State" help="Pre-filled from the stored state, or the state in Every.org's address.">
              <select name="state" defaultValue={irsState} required className={field}>
                <option value="" disabled>
                  Choose a state
                </option>
                {stateOptions().map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <button className={button}>Fill from IRS record</button>
          </form>
        </Section>
      )}

      <Section id="everyorg" title={org.everyOrgId ? "Re-link Every.org record" : "Link to Every.org"}>
        <form action={linkOrganization} className="space-y-3">
          {hidden}
          <Field
            id="everyOrgRef"
            label="Every.org profile or EIN"
            help="The last part of the organization's Every.org address (every.org/againstmalaria → againstmalaria), or its 9-digit EIN. We store only Every.org's id, slug and the EIN; everything else is shown live. If the EIN changes, the verification is removed so someone checks again."
          >
            <input
              name="everyOrgRef"
              required
              defaultValue={org.everyOrgSlug ?? ""}
              className="w-full max-w-md rounded-control border bg-inset px-3 py-2 text-fg"
            />
          </Field>
          <button className={button}>{org.everyOrgId ? "Re-link" : "Link"}</button>
        </form>
      </Section>

      {/* One form on purpose: saving sends every field, so separate forms would clear each other. */}
      <Section id="who-it-serves" title="Who it serves, location and volunteering">
        {!org.serviceArea && <p className="text-sm text-warn">Set who it serves before verifying. Everything else here can wait.</p>}
        <form action={saveLocation} className="space-y-5">
          {hidden}
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-heading">
              Who it serves <span className="font-normal text-warn">(needed to verify)</span>
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {SERVICE_AREAS.map((a) => (
                <label key={a} className="flex gap-3 rounded-control border bg-inset p-3">
                  <input type="radio" name="serviceArea" value={a} defaultChecked={org.serviceArea === a} className="mt-1 h-5 w-5 shrink-0" />
                  <span>
                    <span className="block font-semibold text-heading">{SERVICE_AREA_LABELS[a]}</span>
                    <span className="block text-sm">{SERVICE_AREA_HELP[a]}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="text-sm text-muted">National organizations are listed in their own section on Discover, so local ones aren&apos;t buried.</p>
          </fieldset>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-heading">
              Location <span className="font-normal text-muted">(not needed to verify)</span>
            </h3>
            <p className="text-sm text-muted">
              City, state and ZIP come from the IRS record (above) or you. The county doesn&apos;t, so add it: regions such as South
              Florida match organizations by county. Check the organization&apos;s website or its 990 on ProPublica. Only a city or
              county, never a street address, is shown to donors.{" "}
              <Link href="/admin/guide/verify#location" className="text-link underline">
                How to fill this in
              </Link>
            </p>
            {(org.serviceArea === "LOCAL" || org.serviceArea === "REGIONAL") && !org.locationCounty && (
              <p className="text-sm text-warn">Add the county, or it won&apos;t appear when donors filter by a region.</p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="locationCity" label="City" help="As people write it, e.g. West Palm Beach (not “West Palm Bch”).">
                <input name="locationCity" defaultValue={org.locationCity ?? ""} maxLength={80} className={field} />
              </Field>
              <Field id="locationState" label="State" help="Two-letter code or name. Needed for a city or county.">
                <input name="locationState" defaultValue={org.locationState ?? ""} maxLength={30} className={field} />
              </Field>
              <Field id="locationZip" label="ZIP" help="5 digits.">
                <input name="locationZip" inputMode="numeric" pattern="[0-9]{5}" defaultValue={org.locationZip ?? ""} className={field} />
              </Field>
              <Field id="locationCounty" label="County" help="Without “County”, e.g. Palm Beach. Suggestions are the counties regions use.">
                <input name="locationCounty" list="region-counties" defaultValue={org.locationCounty ?? ""} maxLength={60} className={field} />
              </Field>
              <datalist id="region-counties">
                {regionCounties.map((c) => (
                  <option key={`${c.state}-${c.county}`} value={c.county}>
                    {c.county}, {stateName(c.state)}
                  </option>
                ))}
              </datalist>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-heading">
              Volunteering <span className="font-normal text-muted">(optional; leave unticked if you don&apos;t know yet)</span>
            </h3>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="acceptsVolunteers" defaultChecked={org.acceptsVolunteers} className="h-5 w-5" />
              Takes volunteers (shown on Discover&apos;s &ldquo;Volunteer opportunities&rdquo; filter)
            </label>
            <Field
              id="volunteerUrl"
              label="Volunteer page (optional)"
              help="The organization's own page about volunteering, starting with https://. Shown as a Volunteer button only when “Takes volunteers” is ticked."
            >
              <input name="volunteerUrl" type="url" defaultValue={org.volunteerUrl ?? ""} maxLength={500} className={field} />
            </Field>
          </div>

          <button className={button}>Save</button>
        </form>
        {org.locationManual && org.ein && (
          <form action={allowIrsAddress}>
            {hidden}
            <button className={button}>Let the IRS record replace this address</button>
          </form>
        )}
      </Section>

      <Section id="verification" title="Verification">
        {org.verifiedAt ? (
          <>
            <p className="text-sm">
              Verified <LocalTime value={org.verifiedAt} style="dateTime" />{" "}
              {org.verifiedBy ? (
                <>
                  by <strong className="text-heading">{org.verifiedBy.name?.trim() || org.verifiedBy.email || "an admin"}</strong>
                  {org.verifiedBy.name?.trim() && org.verifiedBy.email && <span className="text-muted"> ({org.verifiedBy.email})</span>}
                </>
              ) : (
                <span className="text-muted">
                  by an admin who is no longer on record (their account was deleted, or it was verified by the
                  development seed)
                </span>
              )}
              .
              {can(actor, "audit.view") && (
                <>
                  {" "}
                  <Link href={`/admin/audit?targetType=organization&targetId=${org.id}`} className="text-link underline">
                    Full history
                  </Link>
                </>
              )}
            </p>
            {org.verificationNote ? (
              <blockquote className="rounded-control border bg-inset p-3 text-sm">
                <span className="font-semibold text-heading">Note: </span>
                {org.verificationNote}
              </blockquote>
            ) : (
              <p className="text-sm text-muted">Verified before notes existed, so there is no note.</p>
            )}
            <form action={unverifyOrganization}>
              {hidden}
              <button className={button}>Remove verification</button>
            </form>
          </>
        ) : (
          <>
            <p className="text-sm text-muted">
              Verifying tells donors a person checked that this is a real, registered US charity in good standing.
              Donors see it once it&apos;s verified, active, has an EIN and can receive gifts through Every.org.{" "}
              <Link href="/admin/guide/verify" className="text-link underline">
                How to verify a nonprofit
              </Link>
            </p>
            <ul className="space-y-2" aria-label="What verifying needs">
              {requirements.map((r) => (
                <li key={r.label} className="flex items-start gap-3 rounded-control border bg-inset p-3 text-sm">
                  <span aria-hidden="true" className={r.state === "done" ? "font-bold text-heading" : "font-bold text-warn"}>
                    {r.state === "done" ? "✓" : r.state === "unknown" ? "?" : "✗"}
                  </span>
                  <span className="space-y-1">
                    <span className="block font-semibold text-heading">
                      {r.label}
                      <span className="sr-only">: {r.state === "done" ? "done" : r.state === "unknown" ? "couldn't check" : "missing"}</span>
                    </span>
                    {r.state !== "done" && (
                      <span className="block">
                        {ERRORS[r.blocker]}{" "}
                        {r.state === "unknown" ? (
                          <span className="text-muted">Reload the page to ask Every.org again.</span>
                        ) : (
                          <a href={`#${r.fix}`} className="text-link underline">
                            Fix it
                          </a>
                        )}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {blocker ? (
              <p className="text-sm text-muted">The verify form appears here once everything above has a ✓.</p>
            ) : (
              <form action={verifyOrganization} className="space-y-4">
                {hidden}
                <fieldset className="space-y-3">
                  <legend className="text-sm font-semibold text-heading">Before you verify, check each one:</legend>
                  {checklist.map((step) => (
                    <label key={step.id} className="flex gap-3 rounded-control border bg-inset p-3">
                      <input type="checkbox" required name={`check-${step.id}`} className="mt-1 h-5 w-5 shrink-0" />
                      <span className="space-y-1">
                        <span className="block font-semibold text-heading">{step.title}</span>
                        <span className="block text-sm">{step.check}</span>
                        {step.links.length > 0 && (
                          <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                            {step.links.map((l) => (
                              <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="text-link underline">
                                {l.label}
                              </a>
                            ))}
                          </span>
                        )}
                      </span>
                    </label>
                  ))}
                  {inHighestImpact && (
                    <p className="rounded-control border border-warn bg-warn-soft p-3 text-sm text-warn">
                      This organization is in Highest Impact. Only: {HIGHEST_IMPACT_RULE} Check{" "}
                      <a href={GIVEWELL_TOP_CHARITIES_URL} target="_blank" rel="noopener noreferrer" className="underline">
                        GiveWell&apos;s Top Charities page
                      </a>
                      .
                    </p>
                  )}
                </fieldset>
                <Field
                  id="verificationNote"
                  label="Verification note"
                  help={`What you checked, in a sentence or two (${VERIFICATION_NOTE_MIN}–${VERIFICATION_NOTE_MAX} characters). Other admins see it next to your name. Example: “IRS listed, not revoked; 990 for 2024 on ProPublica; EIN in website footer.”`}
                >
                  <textarea
                    name="verificationNote"
                    required
                    minLength={VERIFICATION_NOTE_MIN}
                    maxLength={VERIFICATION_NOTE_MAX}
                    rows={3}
                    className="w-full rounded-control border bg-inset px-3 py-2 text-base text-fg"
                  />
                </Field>
                <button className={button}>Verify</button>
              </form>
            )}
          </>
        )}
      </Section>

      <Section title="Charity Navigator rating (optional)">
        <CharityNavigatorBadge rating={org} now={now} detailed />
        {org.cnSource && (
          <p className="text-sm text-muted">
            {org.cnSource === "API" ? "From Charity Navigator's API (refreshed weekly)." : "Entered by an admin from the Charity Navigator profile."}
          </p>
        )}
        {org.ein ? (
          <>
            <form action={saveCharityNavigatorRating} className="grid gap-3 sm:grid-cols-[8rem_8rem_1fr] sm:items-start">
              {hidden}
              <Field id="cnScore" label="Score (0–100)" help="As shown on the profile.">
                <input name="cnScore" inputMode="numeric" required defaultValue={org.cnScore ?? ""} className={field} />
              </Field>
              <Field id="cnStars" label="Stars (0–4)" help="Leave empty if none shown.">
                <input name="cnStars" inputMode="numeric" defaultValue={org.cnStars ?? ""} className={field} />
              </Field>
              <Field
                id="cnProfileUrl"
                label="Profile link"
                help="This organization's Charity Navigator page. Open it, copy the score and stars exactly, then save. The date is set to today."
              >
                <input name="cnProfileUrl" type="url" required defaultValue={org.cnProfileUrl ?? cnProfileUrlFor(org.ein)} className={field} />
              </Field>
              <div className="sm:col-span-3">
                <button className={button}>Save rating</button>
              </div>
            </form>
            {org.cnScore !== null && (
              <form action={removeCharityNavigatorRating}>
                {hidden}
                <button className={button}>Remove rating</button>
              </form>
            )}
            <p className="text-sm">
              <a href={cnProfileUrlFor(org.ein)} target="_blank" rel="noopener" className="text-link underline">
                Open its Charity Navigator profile
              </a>
            </p>
          </>
        ) : (
          <p className="text-sm text-muted">Needs an EIN first.</p>
        )}
      </Section>

      <Section id="visibility" title="Visibility">
        <p className="text-sm text-muted">
          {org.status === "HIDDEN"
            ? "Hidden: donors don't see it anywhere. Nothing is deleted, and past gifts still show in donors' history. Make it active again once the problem is resolved."
            : "Active. If something looks wrong, hide it and ask another admin. Hiding never deletes anything; donors' past gifts stay in their history."}
        </p>
        <form action={org.status === "HIDDEN" ? showOrganization : hideOrganization}>
          {hidden}
          <button className={button}>{org.status === "HIDDEN" ? "Make active" : "Hide"}</button>
        </form>
      </Section>

      <Section title="Categories">
        <p className="text-sm text-muted">
          Tick every cause this organization works on. Donors who follow a cause see its organizations and their news.
        </p>
        <form action={saveCategories} className="space-y-3">
          {hidden}
          <div className="grid gap-2 sm:grid-cols-2">
            {categories.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="categoryIds" value={c.id} defaultChecked={selected.has(c.id)} />
                {c.name}
                {c.slug === HIGHEST_IMPACT_SLUG && <span className="text-sm text-muted">(only: {HIGHEST_IMPACT_RULE})</span>}
              </label>
            ))}
          </div>
          <button className={button}>Save categories</button>
        </form>
      </Section>

      {can(actor, "org.delete") && (
        <Section title="Delete permanently (owner)">
          {org._count.donations > 0 ? (
            <p className="text-sm">
              It has {org._count.donations} donations on record, which are kept for accounting, so it can&apos;t be deleted.
              Hide it instead.
            </p>
          ) : (
            <>
              <p className="text-sm">
                Deletes it with its {org._count.newsItems} news items and everyone&apos;s follows. This can&apos;t be undone;
                hiding it usually does the job.
              </p>
              <form action={deleteOrganization} className="flex flex-wrap items-end gap-2">
                {hidden}
                <label className="space-y-1 text-sm">
                  <span className="block font-semibold text-heading">Type “{CONFIRM_PHRASES.organization}”</span>
                  <input name="confirmation" autoComplete="off" required className="rounded-control border bg-card px-3 py-2 text-base text-fg" />
                </label>
                <button className="rounded-control border border-danger bg-danger-soft px-3 py-1.5 text-sm font-semibold text-danger">
                  Delete permanently
                </button>
              </form>
            </>
          )}
        </Section>
      )}
    </div>
  );
}
