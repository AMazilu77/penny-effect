// Server-side guards for the admin area: every /admin page, every admin
// Server Action and every /api/admin route handler calls one of these with
// the permission it needs (src/lib/permissions.ts). Each call reads the
// user's role and disabled flag from the database, never from the sign-in
// token, so a role change or a disable takes effect on the next request.
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { decideAccess, type AdminAccess } from "@/lib/admin-access";
import type { Action, Role } from "@/lib/permissions";

/** The signed-in staff member, as the database has them now. */
export type Staff = { userId: string; role: Role; name: string | null; email: string | null };

async function currentAccess(action: Action): Promise<{ access: AdminAccess; name: string | null; email: string | null }> {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) return { access: decideAccess(null, null, action), name: null, email: null };
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, disabledAt: true, name: true, email: true },
  });
  return { access: decideAccess(userId, user, action), name: user?.name ?? null, email: user?.email ?? null };
}

/**
 * For admin pages, layouts and Server Actions. Returns the staff member when
 * they may do `action`; otherwise sends signed-out visitors to /signin and
 * shows everyone else a 404, so the area (and its OWNER-only pages) doesn't
 * advertise itself.
 */
export async function requirePermission(action: Action): Promise<Staff> {
  const { access, name, email } = await currentAccess(action);
  if (access.ok) return { userId: access.actor.id, role: access.actor.role, name, email };
  if (access.reason === "signed-out") redirect("/signin");
  notFound();
}

/**
 * For /api/admin route handlers. Returns the staff member, or a JSON error
 * response to return as-is:
 *
 *   const staff = await requirePermissionApi("org.verify");
 *   if (staff instanceof NextResponse) return staff;
 */
export async function requirePermissionApi(action: Action): Promise<Staff | NextResponse> {
  const { access, name, email } = await currentAccess(action);
  if (access.ok) return { userId: access.actor.id, role: access.actor.role, name, email };
  return access.reason === "signed-out"
    ? NextResponse.json({ error: "Not signed in" }, { status: 401 })
    : NextResponse.json({ error: "Forbidden" }, { status: 403 });
}
