// The user list (D-030). ADMINs and OWNERs see it; only OWNERs see the role
// and disable controls. Shows name, email, role, dates and counts, never
// password hashes or tokens (the query selects only what's shown).
import Link from "next/link";
import { LocalTime } from "@/components/ui/LocalTime";
import { requirePermission } from "@/lib/admin";
import {
  defaultDir,
  isDisposableEmail,
  localDayRange,
  localToday,
  parseUserListParams,
  signupDays,
  USER_FLAG_LABELS,
  USER_FLAGS,
  USER_SORT_LABELS,
  userListHref,
  userListOrderBy,
  userListWhere,
  USERS_PER_PAGE,
  type UserListParams,
  type UserSort,
} from "@/lib/admin-users";
import { DEFAULT_TIME_ZONE } from "@/lib/dates";
import { can, parseRole, ROLES } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { Flash } from "../Flash";
import { SignupsChart } from "./SignupsChart";
import { DisabledBadge, RoleBadge, UserControls } from "./UserControls";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const CHART_DAYS = 30;
const field = "rounded-control border bg-card px-3 py-2 text-base text-fg";

async function loadSignups() {
  const today = localToday(new Date());
  const first = signupDays([], today, CHART_DAYS)[0].day;
  // Grouped by day in New York time (createdAt is stored in UTC).
  const rows = await prisma.$queryRaw<{ day: string; count: number }[]>`
    SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${DEFAULT_TIME_ZONE}, 'YYYY-MM-DD') AS "day",
           count(*)::int AS "count"
    FROM "User"
    WHERE "createdAt" >= ${localDayRange(first).gte}
    GROUP BY 1`;
  return signupDays(rows, today, CHART_DAYS);
}

function SortHeader({ params, sort, className = "" }: { params: UserListParams; sort: UserSort; className?: string }) {
  const active = params.sort === sort;
  const dir = active ? (params.dir === "asc" ? "desc" : "asc") : defaultDir(sort);
  return (
    <th scope="col" aria-sort={active ? (params.dir === "asc" ? "ascending" : "descending") : undefined} className={`px-3 py-2 font-semibold ${className}`}>
      <Link href={userListHref(params, { sort, dir })} className="hover:underline">
        {USER_SORT_LABELS[sort]}
        {active && <span aria-hidden="true">{params.dir === "asc" ? " ↑" : " ↓"}</span>}
      </Link>
    </th>
  );
}

export default async function AdminUsersPage({ searchParams }: Props) {
  const staff = await requirePermission("user.view");
  const search = await searchParams;
  const params = parseUserListParams(search);
  const isOwner = can({ id: staff.userId, role: staff.role, disabled: false }, "user.changeRole");
  const back = userListHref(params, { page: params.page });

  const where = userListWhere(params);
  const [days, total, users] = await Promise.all([
    loadSignups(),
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: userListOrderBy(params.sort, params.dir),
      skip: (params.page - 1) * USERS_PER_PAGE,
      take: USERS_PER_PAGE,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
        lastSignInAt: true,
        disabledAt: true,
        hasCompletedOnboarding: true,
        _count: { select: { interests: true, donations: true } },
      },
    }),
  ]);
  const rows = users.map((u) => ({
    ...u,
    role: parseRole(u.role) ?? "USER",
    label: u.name?.trim() || u.email || "(no name)",
    disposable: isDisposableEmail(u.email),
    self: u.id === staff.userId,
  }));
  const pages = Math.max(1, Math.ceil(total / USERS_PER_PAGE));
  const from = total === 0 ? 0 : (params.page - 1) * USERS_PER_PAGE + 1;
  const to = Math.min(total, params.page * USERS_PER_PAGE);
  const filtered = Boolean(params.q || params.role || params.flag || params.day);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">Users</h1>
        <p className="text-sm text-muted">
          {isOwner
            ? "Change roles and disable accounts here. Open someone for more, including the welcome email and deleting an account."
            : "Read-only: only an owner can change roles or disable accounts."}
        </p>
      </header>
      <Flash params={search} />

      <section aria-labelledby="signups-title" className="space-y-3 rounded-card border bg-card p-(--space-card) shadow-sm">
        <h2 id="signups-title" className="font-semibold text-heading">
          Signups per day
        </h2>
        <SignupsChart days={days} hrefFor={(day) => userListHref(params, { day, flag: null, role: null, q: "" })} />
      </section>

      <form method="get" action="/admin/users" className="flex flex-wrap items-end gap-3" role="search">
        <label className="min-w-0 flex-1 basis-56 space-y-1 text-sm">
          <span className="font-semibold text-heading">Search name or email</span>
          <input name="q" defaultValue={params.q} className={`${field} w-full`} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-semibold text-heading">Role</span>
          <select name="role" defaultValue={params.role ?? ""} className={field}>
            <option value="">Any</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r === "USER" ? "User" : r === "ADMIN" ? "Admin" : "Owner"}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-semibold text-heading">Look into</span>
          <select name="flag" defaultValue={params.flag ?? ""} className={field}>
            <option value="">Everyone</option>
            {USER_FLAGS.map((f) => (
              <option key={f} value={f}>
                {USER_FLAG_LABELS[f]}
              </option>
            ))}
          </select>
        </label>
        {params.day && <input type="hidden" name="day" value={params.day} />}
        {params.sort !== "joined" && <input type="hidden" name="sort" value={params.sort} />}
        <button className="rounded-control border bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover">Apply</button>
        {filtered && (
          <Link href="/admin/users" className="py-2 text-sm font-medium text-link underline">
            Clear
          </Link>
        )}
      </form>

      <p className="text-sm text-muted" aria-live="polite">
        {total === 0 ? "No users match." : `Showing ${from}–${to} of ${total}`}
        {params.day && (
          <>
            {" "}
            who joined on {params.day} (New York time).{" "}
            <Link href={userListHref(params, { day: null })} className="text-link underline">
              Any day
            </Link>
          </>
        )}
      </p>

      {/* Phones: one card per user. */}
      <ul className="space-y-3 md:hidden">
        {rows.map((u) => (
          <li key={u.id} className="space-y-2 rounded-card border bg-card p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/admin/users/${u.id}`} className="font-semibold text-link underline">
                {u.label}
              </Link>
              <RoleBadge role={u.role} />
              {u.disabledAt && <DisabledBadge />}
              {u.self && <span className="text-xs text-muted">(you)</span>}
            </div>
            <div className="text-sm [overflow-wrap:anywhere]">
              {u.email ?? "no email"}
              {u.disposable && <span className="block text-xs font-semibold text-warn">disposable email?</span>}
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted">Joined</dt>
              <dd>
                <LocalTime value={u.createdAt} />
              </dd>
              <dt className="text-muted">Last sign-in</dt>
              <dd>{u.lastSignInAt ? <LocalTime value={u.lastSignInAt} /> : "—"}</dd>
              <dt className="text-muted">Causes</dt>
              <dd>{u.hasCompletedOnboarding ? u._count.interests : `${u._count.interests} (onboarding not finished)`}</dd>
              <dt className="text-muted">Donations</dt>
              <dd>{u._count.donations}</dd>
            </dl>
            {isOwner && !u.self && <UserControls user={{ id: u.id, role: u.role, disabled: u.disabledAt !== null, label: u.label }} back={back} />}
          </li>
        ))}
      </ul>

      {/* Wider screens: a sortable table. */}
      <div className="hidden overflow-x-auto rounded-card border bg-card shadow-sm md:block">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Users, sorted by {USER_SORT_LABELS[params.sort].toLowerCase()}</caption>
          <thead className="border-b bg-inset">
            <tr>
              <SortHeader params={params} sort="name" />
              <SortHeader params={params} sort="email" />
              <SortHeader params={params} sort="role" />
              <SortHeader params={params} sort="joined" />
              <SortHeader params={params} sort="lastSignIn" />
              <SortHeader params={params} sort="causes" className="text-right" />
              <SortHeader params={params} sort="donations" className="text-right" />
              {isOwner && (
                <th scope="col" className="px-3 py-2 font-semibold">
                  Owner controls
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} className="border-b align-top last:border-b-0">
                <td className="px-3 py-2">
                  <Link href={`/admin/users/${u.id}`} className="font-medium text-link underline">
                    {u.label}
                  </Link>
                  {u.self && <span className="ms-1 text-xs text-muted">(you)</span>}
                </td>
                <td className="max-w-64 px-3 py-2 [overflow-wrap:anywhere]">
                  {u.email ?? "—"}
                  {u.disposable && <span className="block text-xs font-semibold text-warn">disposable email?</span>}
                </td>
                <td className="space-x-1 px-3 py-2 whitespace-nowrap">
                  <RoleBadge role={u.role} />
                  {u.disabledAt && <DisabledBadge />}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <LocalTime value={u.createdAt} />
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{u.lastSignInAt ? <LocalTime value={u.lastSignInAt} /> : "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {u._count.interests}
                  {!u.hasCompletedOnboarding && (
                    <span className="block text-xs text-muted" title="Never finished onboarding">
                      not onboarded
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{u._count.donations}</td>
                {isOwner && (
                  <td className="px-3 py-2">
                    {u.self ? (
                      <span className="text-xs text-muted">Another owner manages your account</span>
                    ) : (
                      <UserControls user={{ id: u.id, role: u.role, disabled: u.disabledAt !== null, label: u.label }} back={back} />
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm">
          {params.page > 1 ? (
            <Link href={userListHref(params, { page: params.page - 1 })} className="font-medium text-link underline">
              ← Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-muted">
            Page {params.page} of {pages}
          </span>
          {params.page < pages ? (
            <Link href={userListHref(params, { page: params.page + 1 })} className="font-medium text-link underline">
              Next →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
