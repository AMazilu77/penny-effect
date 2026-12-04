// The OWNER's controls for one user: role and disable/enable. Not rendered
// for ADMINs (they see roles read-only) or on the OWNER's own row; the
// actions check both again on the server (D-030).
import type { Role } from "@/lib/permissions";
import { setDisabled } from "./actions";
import { RoleForm } from "./RoleForm";

const small = "rounded-control border bg-card px-3 py-1.5 text-sm font-semibold hover:bg-inset";

export function UserControls({
  user,
  back,
}: {
  user: { id: string; role: Role; disabled: boolean; label: string };
  back: string;
}) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      <RoleForm userId={user.id} role={user.role} back={back} name={user.label} />
      <form action={setDisabled}>
        <input type="hidden" name="userId" value={user.id} />
        <input type="hidden" name="back" value={back} />
        <input type="hidden" name="intent" value={user.disabled ? "enable" : "disable"} />
        <button className={`${small} ${user.disabled ? "text-fg" : "text-danger"}`} aria-label={`${user.disabled ? "Re-enable" : "Disable"} ${user.label}`}>
          {user.disabled ? "Re-enable" : "Disable"}
        </button>
      </form>
    </div>
  );
}

const ROLE_STYLE: Record<Role, string> = {
  USER: "bg-inset text-muted",
  ADMIN: "border-primary text-primary",
  OWNER: "border-primary bg-primary text-on-primary",
};

export function RoleBadge({ role }: { role: Role }) {
  return (
    <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-semibold ${ROLE_STYLE[role]}`}>
      {role === "USER" ? "User" : role === "ADMIN" ? "Admin" : "Owner"}
    </span>
  );
}

export function DisabledBadge() {
  return <span className="inline-block rounded-full border border-danger bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger">Disabled</span>;
}
