// One user, for staff (D-030). ADMINs see the details read-only. OWNERs also
// get the role and disable controls, "Resend welcome email" for admins, a
// permanent delete with typed confirmation, and this account's audit history.
import Link from "next/link";
import { notFound } from "next/navigation";
import { LocalTime } from "@/components/ui/LocalTime";
import { requirePermission } from "@/lib/admin";
import { isDisposableEmail } from "@/lib/admin-users";
import { auditActionLabel } from "@/lib/audit";
import { emailStatus } from "@/lib/mailer";
import { can, CONFIRM_PHRASES, isStaffRole, parseRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { Flash } from "../../Flash";
import { deleteUser, resendWelcome } from "../actions";
import { DisabledBadge, RoleBadge, UserControls } from "../UserControls";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const button = "rounded-control border bg-card px-3 py-1.5 text-sm font-semibold text-fg hover:bg-inset";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-card border bg-card p-(--space-card) shadow-sm">
      <h2 className="font-semibold text-heading">{title}</h2>
      {children}
    </section>
  );
}

export default async function AdminUserPage({ params, searchParams }: Props) {
  const staff = await requirePermission("user.view");
  const [{ id }, search] = await Promise.all([params, searchParams]);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) notFound();
  const actor = { id: staff.userId, role: staff.role, disabled: false };
  const isOwner = can(actor, "user.changeRole");

  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
      lastSignInAt: true,
      disabledAt: true,
      hasCompletedOnboarding: true,
      accounts: { select: { provider: true } },
      _count: { select: { interests: true, donations: true, follows: true, verifiedOrganizations: true } },
    },
  });
  if (!user) notFound();
  const history = can(actor, "audit.view")
    ? await prisma.auditLog.findMany({
        where: { OR: [{ targetType: "user", targetId: user.id }, { actorId: user.id }] },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { id: true, createdAt: true, actorLabel: true, actorId: true, action: true, targetLabel: true, details: true },
      })
    : [];

  const role = parseRole(user.role) ?? "USER";
  const label = user.name?.trim() || user.email || "(no name)";
  const self = user.id === staff.userId;
  const back = `/admin/users/${user.id}`;
  const signIn = [user.accounts.some((a) => a.provider === "google") ? "Google" : null].filter(Boolean);
  const email = emailStatus();

  return (
    <div className="space-y-6">
      <p className="text-sm">
        <Link href="/admin/users" className="font-medium text-link underline">
          ← All users
        </Link>
      </p>
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold break-all">{label}</h1>
        <RoleBadge role={role} />
        {user.disabledAt && <DisabledBadge />}
        {self && <span className="text-sm text-muted">(you)</span>}
      </header>
      <Flash params={search} />

      <Section title="Account">
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="font-semibold text-heading">Email</dt>
          <dd className="break-all">
            {user.email ?? "none"}
            {isDisposableEmail(user.email) && <span className="ms-1 font-semibold text-warn">(a known disposable-email service)</span>}
          </dd>
          <dt className="font-semibold text-heading">Signs in with</dt>
          <dd>{signIn.length > 0 ? signIn.join(", ") : "Email and password"}</dd>
          <dt className="font-semibold text-heading">Joined</dt>
          <dd>
            <LocalTime value={user.createdAt} style="dateTime" />
          </dd>
          <dt className="font-semibold text-heading">Last sign-in</dt>
          <dd>{user.lastSignInAt ? <LocalTime value={user.lastSignInAt} style="dateTime" /> : "None recorded (recording started with roles, D-030)"}</dd>
          <dt className="font-semibold text-heading">Onboarding</dt>
          <dd>{user.hasCompletedOnboarding ? `Finished, ${user._count.interests} causes picked` : "Never finished"}</dd>
          <dt className="font-semibold text-heading">Activity</dt>
          <dd>
            {user._count.donations} donations, follows {user._count.follows} organizations
            {user._count.verifiedOrganizations > 0 && `, verified ${user._count.verifiedOrganizations} organizations`}
          </dd>
          {user.disabledAt && (
            <>
              <dt className="font-semibold text-heading">Disabled</dt>
              <dd>
                <LocalTime value={user.disabledAt} style="dateTime" />
              </dd>
            </>
          )}
        </dl>
      </Section>

      {isOwner && !self && (
        <Section title="Role and access">
          <p className="text-sm text-muted">
            Changes take effect on their next page load. Disabling signs them out and stops them signing in, with a
            password or with Google, until you re-enable them.
          </p>
          <UserControls user={{ id: user.id, role, disabled: user.disabledAt !== null, label }} back={back} />
        </Section>
      )}
      {isOwner && self && (
        <Section title="Role and access">
          <p className="text-sm text-muted">
            You can&apos;t change your own role or disable your own account, so the site always keeps an owner. Another
            owner can.
          </p>
        </Section>
      )}

      {isOwner && isStaffRole(role) && !user.disabledAt && (
        <Section title="Admin welcome email">
          <p className="text-sm text-muted">
            Sent automatically when someone becomes an admin or owner.{" "}
            {email.configured ? "Send it again if they lost it." : "Email isn't set up yet (see Settings), so sending does nothing for now."}{" "}
            The same note is always at{" "}
            <Link href="/admin/welcome" className="text-link underline">
              /admin/welcome
            </Link>
            .
          </p>
          <form action={resendWelcome}>
            <input type="hidden" name="userId" value={user.id} />
            <input type="hidden" name="back" value={back} />
            <button className={button}>Resend welcome email</button>
          </form>
        </Section>
      )}

      {can(actor, "user.delete") && !self && (
        <Section title="Delete this account">
          <p className="text-sm">
            Permanent. Their causes, follows, picture and sign-in links are deleted. Their donations are kept for
            accounting but no longer linked to them. For a suspicious account, disabling is usually enough and can be undone.
          </p>
          <form action={deleteUser} className="space-y-2">
            <input type="hidden" name="userId" value={user.id} />
            <label className="block space-y-1 text-sm">
              <span className="font-semibold text-heading">Type “{CONFIRM_PHRASES.user}” to confirm</span>
              <input name="confirmation" autoComplete="off" required className="w-full max-w-sm rounded-control border bg-card px-3 py-2 text-base text-fg" />
            </label>
            <button className="rounded-control border border-danger bg-danger-soft px-3 py-1.5 text-sm font-semibold text-danger">
              Delete account permanently
            </button>
          </form>
        </Section>
      )}

      {history.length > 0 && (
        <Section title="Audit history">
          <ul className="space-y-2 text-sm">
            {history.map((h) => (
              <li key={h.id}>
                <LocalTime value={h.createdAt} style="dateTime" /> · <span className="font-semibold">{auditActionLabel(h.action)}</span>{" "}
                {h.actorId === user.id ? `(by them) ${h.targetLabel ?? ""}` : `by ${h.actorLabel}`}
              </li>
            ))}
          </ul>
          <Link href={`/admin/audit?targetType=user&targetId=${user.id}`} className="text-sm font-medium text-link underline">
            Open in the audit log
          </Link>
        </Section>
      )}
    </div>
  );
}
