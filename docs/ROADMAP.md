# Roadmap to MVP

_Last updated: 2026-12-03_

Work top to bottom. Each milestone should leave the live site working. Check items off and update `docs/STATUS.md` as you go. D-numbers (D-001 etc.) refer to the private decisions log in `../penny-effect-docs/DECISIONS.md`.

## Milestone 0 — Stabilize (no new features) — ✅ done 2026-11-11 (two items deferred by owner)

- [x] Check current stable Next.js, React, NextAuth/Auth.js, Prisma, Tailwind versions and open security advisories; write the target versions into the private decisions log (`../penny-effect-docs/DECISIONS.md`) — done 2026-11-10, see D-007
- [x] Upgrade Next.js + React (follow official codemods/upgrade guides), align `eslint-config-next` — Next 16.4.6, React 19.3.1, Node 22
- [x] Decide NextAuth v4 vs Auth.js v5 (D-003) and do that migration if chosen — decided: stay on v4, patched to 4.24.15
- [x] Upgrade Prisma; regenerate client; confirm migrations apply cleanly to a fresh Neon branch — Prisma 7.10.1 + Neon adapter; all 6 migrations verified from empty on `development`
- [x] Delete `/api/debug/env` and its middleware exemption
- [x] Consolidate to one Prisma client (`@/lib/prisma`); delete `lib/db.ts`
- [x] Import `authOptions` only from `@/lib/auth`
- [x] Remove `ignoreDuringBuilds`; fix lint errors; remove `any`s in touched files — `pnpm lint` clean, no `any` left in `src/`
- [x] Add a test runner (Vitest) and CI (GitHub Actions: install, lint, typecheck, test, build)
- [ ] Separate dev/preview database from production (Neon branch); confirm Vercel env scoping — _deferred by owner. Local dev uses the Neon `development` branch; Vercel Preview still uses production._ Now a **blocking first item of Milestone 3** (steps there).
- [ ] _Deferred:_ Migrate Neon project off Azure East US 2 (Neon has deprecated Azure regions)
- [x] Replace README with real setup instructions

## Milestone 1 — Honest foundation — ✅ done

- [x] Migrate `Donation.amount Float` → `amountCents Int` + `currency`; add `status` (pending/completed/failed) and `externalId` for partner reference — add step, then remove step (#35 requires `amountCents`, #36 drops `amount`)
- [x] Unique constraint on `UserInterest(userId, categoryId)`; onboarding accepts only existing category IDs (zod)
- [x] Remove the empty `UserLocation` upsert (location is out of scope) — upsert and "Enable location" button removed; table left in place
- [x] Middleware protects all signed-in routes — `src/proxy.ts` + `lib/protected-routes.ts` (tested)
- [x] Dashboard: real totals/history from the DB, or real empty states — paid vs "recorded, not yet paid" (D-011), causes followed, recent gifts
- [x] Inbox: real donation receipts only, or hide the route — hidden (page and nav links removed) until Milestone 3 receipts
- [x] Remove `console.log` of user data
- [x] Add Google sign-in — no automatic account linking; verified Google emails only

## Milestone 2 — Real nonprofits — ✅ done

- [x] Hide seeded placeholder news: the feed shows only `NewsItem`s with a `sourceUrl`, and the seed no longer invents headlines
- [x] Choose nonprofit data source (D-002); add EIN/registry fields to `Organization`, plus `verifiedAt` — Every.org (D-012); `ein`/`everyOrgId`/`everyOrgSlug`, `verifiedAt`/`verifiedById`, `status`, `User.role`, `CauseCategory.slug`, Highest Impact category (D-013)
- [x] Replace mock `/api/charities` with real search; wire Discover chips to category filtering — `/discover?category=<slug>&q=`, only verified orgs; `/charities` redirects
- [x] Admin-only area (role on `User`) to add/verify organizations and post `NewsItem`s — `/admin`: Every.org import/link/verify/hide/categories; news with a required source link (only for active, verified orgs)
- [x] Seed script: safe, idempotent, never deletes in production — upserts only, refuses `VERCEL_ENV=production`, real nonprofits with EINs, no news

Also shipped alongside Milestone 2 (from the Local and Giving paths plans in the private docs repo):

- [x] Follow / unfollow organizations (#57); feed views Following / My causes / All (#58), opening on a tab that has updates and remembering the tab picked; dashboard shows 5 gifts and 5 followed orgs with `/donations` and `/following` pages (#59)
- [x] Discover: filter by the organization's state and city (#60)
- [x] "Why give" page with sourced data (#61, D-026), read as short cards with their own URLs (#62; image policy D-027)

## Milestone 3 — Real giving

Partner: Every.org (D-001 accepted). Build against Every.org staging first (`https://partners-staging.every.org/v0.2`, a separate staging account). Groundwork already merged behind `DONATIONS_CHECKOUT_ENABLED`, which is always off on Vercel production (#50, #51); see `docs/STATUS.md` → Donate.

- [ ] **BLOCKING: separate Vercel Preview database before any real payment testing.** Until this is checked off, no payment test (staging or real) runs on a Vercel Preview, and checkout stays off on Preview. Why: as of 2026-11-14 one `DATABASE_URL` in Vercel is scoped to **Production, Preview and Development**, so every PR preview reads and writes the **production** database, and `vercel env pull` would write the production URL into `.env.local`. A staging webhook hitting a preview would mark test-card gifts as Paid in production. Owner steps (about 20 minutes):
  1. **Neon → Branches → Create branch.** Name `preview`, parent = the production branch. If Neon offers **Schema only**, choose it (no user data copied). Otherwise it copies real users: treat it like production (don't share its URL, don't paste rows).
  2. On the new branch, click **Connect** and copy two strings: **pooled** (host contains `-pooler`) and **direct** (no `-pooler`). Put them in your password manager only, never in chat, a PR or an issue.
  3. **Vercel → penny-effect → Settings → Environment Variables → `DATABASE_URL` → Edit:** untick **Preview** and **Development**, leaving **Production** only. Save.
  4. **Add `DATABASE_URL`** with the `preview` **pooled** string, environment **Preview** only. Add **`DIRECT_URL`** with the `preview` **direct** string, **Preview** only.
  5. Point Vercel **Development** (used by `vercel env pull` / `vercel dev`) at the Neon `development` branch: add `DATABASE_URL` (pooled) for **Development** only. Then edit the existing Development-only `DIRECT_URL` and check it is the `development` branch's direct string (not production's).
  6. **Migrate the preview branch** from your laptop (preview builds never migrate, by design): `DIRECT_URL='<preview direct string>' pnpm prisma migrate deploy`. It should end with "All migrations have been successfully applied". Repeat this after every merged PR that adds a migration, until we automate it.
  7. If you want sample organizations there: `DIRECT_URL='<preview direct>' DATABASE_URL='<preview pooled>' pnpm prisma db seed`. Never against production.
  8. **Vercel → Deployments →** latest Preview → **⋯ → Redeploy** (untick "Use existing Build Cache"). Env changes only apply to new deployments.
  9. **Check:** on that preview, sign up with a throwaway address (e.g. `preview-check+1@<your domain>`). In the Neon SQL Editor, run `SELECT count(*) FROM "User" WHERE email = 'preview-check+1@<your domain>';` on **`preview`** (expect 1) and on **production** (expect 0).
  10. Tell me it's done. I'll then update the README, M3-PLAN ("Why not Vercel Preview?") and the env table, and add the preview-branch migration to the merge checklist.
  - Also worth checking while you're there: `NEXTAUTH_URL` is shared by Preview and Production. If it is the production URL, sign-in on a preview redirects to production. Leaving it unset for **Preview** lets NextAuth use the preview's own URL. Google sign-in on previews would also need the preview URL as an authorized redirect, so email sign-in is enough there.
- [x] Integrate Every.org: checkout for a single gift — Give page `/give/<slug>` with a $10 minimum and the partner disclosure; Donate Link with our id (`partner_donation_id`) and return URLs (giving PR, 2026-11-23)
- [x] Record donation as pending on start; mark completed from Every.org's webhook — never from client-side claims alone — stores the amount Every.org reports; thanks page waits for the webhook
- [ ] **Owner:** one real test payment on Every.org **staging** (test card) through a tunnel, with the staging webhook registered. Every.org staging blocks automated browsers, so this can't be scripted
- [x] Pending cleanup: a checkout Every.org hasn't confirmed within 48 hours shows as "Not completed" (display only, never deleted)
- [x] Legacy rows: every donation from before real payments (19 on production) is marked `legacy`, listed in history as "Before real payments, not counted", and excluded from all totals
- [x] Verify webhooks with the bearer token in the `Authorization` header; never treat `webhook_token` (part of the donate link) as a secret — constant-time check, fails closed (D-014 update); confirm on staging
- [ ] Handle refund/dispute events and donor-data-exclusion payloads (being enabled on staging, requested 2026-11-21) — donor-data exclusion handled: always matched by `partnerDonationId`, never by email (Every.org confirmed 2026-12-01 that amount, nonprofit and `partnerDonationId` are still sent); refund/dispute handled with an **assumed** payload shape until Every.org sends real ones
- [x] Respect Every.org's $10 minimum for card and bank gifts (D-017; crypto has none): only gifts of $10+ get a Donate Link (`CHECKOUT_MIN_CENTS`); the Give page refuses less; smaller dashboard entries stay recorded intentions for the Penny Jar
- [x] Receipts: history shows confirmed gifts with Every.org's confirmation date and net amount, and says Every.org emails the tax receipt. Every.org's webhook has no receipt link (docs checked 2026-11-23); add one if Every.org ever provides it
- [x] Crypto giving through the partner: Every.org has no minimum for crypto (their answer, 2026-12-01). The Give page offers "Crypto" (Every.org's crypto checkout, `method=crypto`, no amount in the link because Every.org doesn't document its unit for crypto; we store what the webhook reports). Card/bank keep the $10 minimum. Still to confirm on staging: the `currency` and `paymentMethod` Every.org reports for a crypto gift
- [x] Rate limiting on register, sign-in, donate — Postgres counters (D-018, #52)

## Milestone 3.5 — Profile page (private) — ✅ built (profile PR, 2026-11-22)

A signed-in user's own page at `/profile`. Not visible to other users (public profiles are out of scope, charter §6), but the data is stored so a public view could be added later.

- [x] `/profile`: display name, email (read-only), sign-in method
- [x] Profile picture: upload, replace, remove (JPEG/PNG/WebP, ≤ 2 MB, cropped to a square); default is the Google avatar for Google sign-ins, otherwise initials — stored as a 256px WebP in Postgres (`UserAvatar`), no new service
- [x] Short bio: plain text, up to 500 characters (raised from 280), live character count
- [x] Organizations I follow, with links and Unfollow (reuses `OrganizationFollow`)
- [x] Edit chosen causes (reuses onboarding validation — existing category IDs only)
- [x] Giving history from real `Donation` rows with status; real empty state if none. Receipt links wait on Milestone 3 (Every.org's webhook has no receipt link; it emails the receipt)
- [x] "Most supported": the organization and the cause given to most, from completed donations only, with total and number of gifts; real empty state
- [x] Privacy setting: appear by name or anonymously in any public/collective totals — default anonymous (`User.showNameInTotals`; nothing reads it until collective totals)
- [x] Account settings: change password (credentials users); delete account, keeping donation records anonymized for accounting (`Donation.userId` set to NULL, `userDeletedAt`, message cleared)

## Milestone 3.6 — Local nonprofits: filter by location — ✅ built (local nonprofits PR, 2026-11-22)

People looking to support or volunteer with organizations in their area can filter by a location **they choose**; nothing is detected or recommended automatically (D-028, charter §5 item 3). Small local nonprofits are first-class, and every one is still admin-verified.

- [x] `Organization`: city, county, state, ZIP; service area (local / regional / statewide / national; required to verify); `acceptsVolunteers` and `volunteerUrl`. City/state/ZIP from Every.org (IRS short forms expanded), county by an admin; an admin's address survives refreshes. No lat/lng (no cheap source without a geocoding service)
- [x] `Region` table of counties, as data: Palm Beach County, Broward County, Miami-Dade County, South Florida (= the three), inserted by the migration; admins add more
- [x] "My area" on the user (a region, or a city + state; never an address; default none), set on the profile or from Discover's filter
- [x] Discover: area (region or state) + city filter, "Volunteer opportunities" toggle, combined with cause and search; national organizations in their own section
- [x] Feed: "Near me" tab when My area is set (prompt otherwise), following the never-empty default rule
- [x] Organization page: where it's based, who it serves, Volunteer link
- [x] Admin: location/service area/volunteering form per organization, `/admin/regions`, guide section
- [ ] **Owner:** fill in county and service area for production organizations, and add local nonprofits through the admin import (four Palm Beach County ones with checked EINs are in the PR description)

## Milestone 3.7 — Admin roles (D-030) — ✅ built (admin roles PR, 2026-12-03)

- [x] Roles USER / ADMIN / OWNER; permissions in one place (`src/lib/permissions.ts`), checked server-side on every admin page and action with the role from the database
- [x] `/admin/users` (search, sort, suspicious-account filters, signups per day), OWNER role changes and disable/re-enable, permanent deletes with typed confirmation, safety rails
- [x] Audit log (`/admin/audit`, OWNER), who verified each organization, news unpublish/edit
- [x] Admin welcome: in-app on first visit and at `/admin/welcome`; email through Resend; editable "where we need help" at `/admin/settings`
- [x] **Owner:** after the PR is live, make your account OWNER with the SQL in the PR, then check the before/after query (done 2026-12-06)
- [ ] **Owner:** set up Resend (account, domain, `RESEND_API_KEY`, `EMAIL_FROM` in Vercel Production; steps in README → Email), then "Resend welcome email" for existing admins
- [ ] **Owner:** run the suspicious-accounts queries from the PR on production and decide what to disable (nothing is deleted automatically)

## Milestone 4 — Penny Jar

- [ ] Model: jar per user per cause/org, recurring intention amount + cadence, running tally, checkout threshold (card jars: threshold ≥ $10, labelled as a delayed transaction)
- [ ] Weekly/monthly accrual (Vercel Cron) — tally only, no charges
- [ ] Nudge when threshold is reached; one-click checkout of the accumulated amount via the partner
- [ ] Collective totals page ("everyone's pennies"): per-cause totals and number of givers, computed only from completed donations — e.g. "1,240 people gave to Oceans this month". Names appear only for users who chose to be shown (Milestone 3.5 privacy setting), never with amounts
- [ ] Anonymous new-giver count ("38 new givers joined this week") — counts only, no names or amounts

## Milestone 5 — Launch polish

- [ ] Brand pass using the Lorenz-attractor identity; mobile-first QA
- [ ] Privacy policy, terms, clear statement that donations are processed by the partner
- [ ] Error monitoring, basic analytics
- [ ] Clear test donations and test accounts from production (owner's test data from Milestones 0–1, incl. duplicate PENDING donations recorded before the idempotency fix); confirm before deleting, never via the seed script
- [ ] End-to-end real donation on production verified

## Recurring and backlog

- [ ] **Every year (next: November 2027): refresh the Why give numbers.** Re-download each dataset in `src/data/impact/` from the `dataUrl` it records, re-check GiveWell's current cost-per-life estimates and the licence of every source, update `retrieved` / `asOf`, and get the owner to re-review every claim before merging. The list of claims is in the PR that added `/why-give`.
- [x] _Backlog:_ a subtle animated Lorenz attractor on the home page (done in #75, behind every page, 2026-12-06). It must respect `prefers-reduced-motion` (show the still mark instead), stay lightweight (no large animation library), and never distract from the text.

## Later (post-MVP, not scheduled)

- Local, later (D-028): events with dates (charity 5Ks, adoption days), maps, distance/radius search (ZIP centroids), suggesting a county from the ZIP (Census ZIP-to-county file), finding local orgs in bulk from the IRS BMF. Detecting a user's location automatically stays out of scope (charter §6)

- Opt-in consistency recognition (days given, streaks) — never ranked by dollar amount
- The Penny Effect's own EA score (impact per dollar) once the method is defined; never using Charity Navigator scores as an input (D-016). Charity Navigator ratings themselves are already shown as information (#49); manual entries wait on CN's answer about copying from their site
- Comments/reactions on org news posts, if any community interaction is wanted (instead of user messaging)
