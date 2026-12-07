"use client";
// The OWNER's role picker for one user. Choosing OWNER shows a required box
// confirming they get full control; the server checks it again (D-030).
import { useId, useState } from "react";
import { ROLES, type Role } from "@/lib/permissions";
import { changeRole } from "./actions";

const LABELS: Record<Role, string> = { USER: "User", ADMIN: "Admin", OWNER: "Owner" };

export function RoleForm({ userId, role, back, name }: { userId: string; role: Role; back: string; name: string }) {
  const [chosen, setChosen] = useState<Role>(role);
  // Unique per form: the list renders each user twice (phone cards, desktop table).
  const id = useId();
  return (
    <form action={changeRole} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="back" value={back} />
      <label htmlFor={id} className="sr-only">
        Role for {name}
      </label>
      <select
        id={id}
        name="role"
        value={chosen}
        onChange={(e) => setChosen(e.target.value as Role)}
        className="rounded-control border bg-card px-2 py-1.5 text-sm text-fg"
      >
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {LABELS[r]}
          </option>
        ))}
      </select>
      <button
        disabled={chosen === role}
        className="rounded-control border bg-card px-3 py-1.5 text-sm font-semibold text-fg hover:bg-inset disabled:opacity-50"
      >
        Save role
      </button>
      {chosen === "OWNER" && chosen !== role && (
        <label className="flex basis-full items-start gap-2 text-sm text-warn">
          <input type="checkbox" name="confirmOwner" required className="mt-1" />
          <span>Give {name} full control, including changing or removing your own access.</span>
        </label>
      )}
    </form>
  );
}
