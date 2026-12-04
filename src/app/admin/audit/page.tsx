// The audit log (D-030), OWNER only: who did what to what, and when, newest
// first. Rows are never edited or deleted.
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { LocalTime } from "@/components/ui/LocalTime";
import { chip } from "@/components/ui/buttons";
import { requirePermission } from "@/lib/admin";
import { AUDIT_GROUPS, auditActionLabel, type AuditGroup } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const PER_PAGE = 50;
const GROUP_LABELS: Record<AuditGroup, string> = { users: "Accounts", organizations: "Organizations", news: "News", settings: "Settings" };
const TARGET_TYPES = ["user", "organization", "news", "settings"] as const;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** Where a log row's target can be opened, if it still has a page (not after a delete). */
function targetHref(type: string, id: string | null, action: string): string | null {
  if (!id || action.endsWith(".deleted")) return null;
  if (type === "user") return `/admin/users/${id}`;
  if (type === "organization") return `/admin/organizations/${id}`;
  return null;
}

function Details({ value }: { value: Prisma.JsonValue }) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value).filter(([, v]) => v !== null && v !== "");
  if (entries.length === 0) return null;
  return (
    <dl className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
      {entries.map(([k, v]) => (
        <div key={k} className="min-w-0 break-words">
          <dt className="inline font-semibold">{k}:</dt> <dd className="inline whitespace-pre-line">{String(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function AuditPage({ searchParams }: Props) {
  await requirePermission("audit.view");
  const search = await searchParams;
  const groupParam = one(search.group);
  const group = groupParam && Object.hasOwn(AUDIT_GROUPS, groupParam) ? (groupParam as AuditGroup) : null;
  const typeParam = one(search.targetType);
  const targetType = (TARGET_TYPES as readonly string[]).includes(typeParam ?? "") ? typeParam : undefined;
  const idParam = one(search.targetId);
  const targetId = idParam && /^[A-Za-z0-9_.-]{1,80}$/.test(idParam) ? idParam : undefined;
  const pageNum = Number.parseInt(one(search.page) ?? "1", 10);
  const page = Number.isFinite(pageNum) && pageNum >= 1 && pageNum <= 10_000 ? pageNum : 1;

  const where: Prisma.AuditLogWhereInput = {
    ...(group ? { action: { in: [...AUDIT_GROUPS[group]] } } : {}),
    ...(targetType ? { targetType } : {}),
    ...(targetId ? { targetId } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PER_PAGE, take: PER_PAGE }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const href = (changes: Record<string, string | number | null>) => {
    const qs = new URLSearchParams();
    const merged = { group, targetType, targetId, page: 1, ...changes };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "page" && v === 1)) qs.set(k, String(v));
    const s = qs.toString();
    return s ? `/admin/audit?${s}` : "/admin/audit";
  };

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">Audit log</h1>
        <p className="text-sm text-muted">
          Every role change, account disable, verification, deletion, news publish/unpublish, welcome email and settings
          change, newest first. Only owners see this page. Nothing here can be edited or removed.
        </p>
      </header>

      <nav aria-label="Filter" className="flex flex-wrap gap-2">
        <Link href={href({ group: null })} className={chip(!group)} aria-current={!group ? "page" : undefined}>
          Everything
        </Link>
        {(Object.keys(AUDIT_GROUPS) as AuditGroup[]).map((g) => (
          <Link key={g} href={href({ group: g })} className={chip(group === g)} aria-current={group === g ? "page" : undefined}>
            {GROUP_LABELS[g]}
          </Link>
        ))}
      </nav>
      {targetId && (
        <p className="text-sm">
          Showing entries about one {targetType ?? "item"}.{" "}
          <Link href={href({ targetType: null, targetId: null })} className="text-link underline">
            Show all
          </Link>
        </p>
      )}

      <ol className="divide-y rounded-card border bg-card shadow-sm">
        {rows.map((r) => {
          const link = targetHref(r.targetType, r.targetId, r.action);
          return (
            <li key={r.id} className="space-y-0.5 p-3 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-semibold text-heading">{auditActionLabel(r.action)}</span>
                <span>
                  {link ? (
                    <Link href={link} className="text-link underline">
                      {r.targetLabel ?? r.targetId}
                    </Link>
                  ) : (
                    (r.targetLabel ?? r.targetId ?? "")
                  )}
                </span>
              </div>
              <div className="text-muted">
                <LocalTime value={r.createdAt} style="dateTime" /> · by {r.actorLabel}
              </div>
              <Details value={r.details} />
            </li>
          );
        })}
        {rows.length === 0 && <li className="p-3 text-muted">Nothing recorded yet.</li>}
      </ol>

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm">
          {page > 1 ? (
            <Link href={href({ page: page - 1 })} className="font-medium text-link underline">
              ← Newer
            </Link>
          ) : (
            <span />
          )}
          <span className="text-muted">
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link href={href({ page: page + 1 })} className="font-medium text-link underline">
              Older →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
