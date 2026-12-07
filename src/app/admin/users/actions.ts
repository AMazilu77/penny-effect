"use server";
// Server Actions for /admin/users (D-030). Each one checks its permission
// with the role read from the database (requirePermission), validates its
// input with zod, and reports back with a ?notice= or ?error= code. The
// safety rails (src/lib/permissions.ts) are checked again inside each
// change's transaction (src/lib/user-admin-store.ts).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/admin";
import type { ErrorCode, NoticeCode } from "@/lib/admin-orgs";
import { formDataToObject } from "@/lib/admin-orgs";
import { safeUsersPath, withParam } from "@/lib/admin-users";
import { sendAdminWelcome, type WelcomeResult } from "@/lib/admin-welcome-send";
import { auditActor } from "@/lib/audit";
import { isPromotion, parseRole, ROLES, type AccountChangeBlocker } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { changeUserRole, deleteUserAccount, setUserDisabled } from "@/lib/user-admin-store";

const BLOCKER_ERRORS: Record<AccountChangeBlocker, ErrorCode> = {
  "not-allowed": "user-not-allowed",
  "not-found": "user-not-found",
  self: "user-self",
  "no-change": "user-no-change",
  "last-owner": "user-last-owner",
  "owner-confirm": "user-owner-confirm",
  confirm: "user-confirm",
};

const userId = z.string().trim().min(1).max(64);

function done(back: string, notice: NoticeCode): never {
  revalidatePath("/admin", "layout");
  redirect(withParam(back, "notice", notice));
}

function fail(back: string, error: ErrorCode): never {
  redirect(withParam(back, "error", error));
}

const WELCOME_NOTICE: Record<WelcomeResult["status"], NoticeCode> = {
  sent: "role-changed-welcome-sent",
  "not-configured": "role-changed-welcome-off",
  failed: "role-changed-welcome-failed",
  "no-email": "role-changed-welcome-no-email",
};

/** Changes one user's role (OWNER only). Sends the admin welcome on a promotion. */
export async function changeRole(formData: FormData) {
  const staff = await requirePermission("user.changeRole");
  const raw = formDataToObject(formData);
  const back = safeUsersPath(raw.back);
  const input = z
    .object({ userId, role: z.enum(ROLES), confirmOwner: z.literal("on").optional() })
    .safeParse(raw);
  if (!input.success) fail(back, "user-invalid");

  const actor = auditActor(staff);
  const result = await changeUserRole({
    actor,
    targetId: input.data.userId,
    newRole: input.data.role,
    confirmedOwner: input.data.confirmOwner === "on",
  });
  if (!result.ok) fail(back, BLOCKER_ERRORS[result.reason]);

  const { before, after } = result.value;
  if (isPromotion(before, after) && after !== "USER") {
    // After the change is saved; never undoes it (sendAdminWelcome never throws).
    const welcome = await sendAdminWelcome({ ...result.value, role: after }, actor, "promoted");
    done(back, WELCOME_NOTICE[welcome.status]);
  }
  done(back, "role-changed");
}

/** Disables or re-enables an account (OWNER only). */
export async function setDisabled(formData: FormData) {
  const staff = await requirePermission("user.disable");
  const raw = formDataToObject(formData);
  const back = safeUsersPath(raw.back);
  const input = z.object({ userId, intent: z.enum(["disable", "enable"]) }).safeParse(raw);
  if (!input.success) fail(back, "user-invalid");
  const actor = auditActor(staff);
  const disable = input.data.intent === "disable";
  const result = await setUserDisabled({ actor, targetId: input.data.userId, disable });
  if (!result.ok) fail(back, BLOCKER_ERRORS[result.reason]);
  done(back, disable ? "user-disabled" : "user-enabled");
}

/** Deletes an account for good (OWNER only, typed confirmation). */
export async function deleteUser(formData: FormData) {
  const staff = await requirePermission("user.delete");
  const raw = formDataToObject(formData);
  const input = z.object({ userId, confirmation: z.string().max(100) }).safeParse(raw);
  if (!input.success) fail("/admin/users", "user-invalid");
  const back = safeUsersPath(`/admin/users/${input.data.userId}`);
  const result = await deleteUserAccount({ actor: auditActor(staff), targetId: input.data.userId, confirmation: input.data.confirmation });
  if (!result.ok) fail(back, BLOCKER_ERRORS[result.reason]);
  done("/admin/users", "user-deleted");
}

/** Sends the admin welcome email again (OWNER only), e.g. after email was set up. */
export async function resendWelcome(formData: FormData) {
  const staff = await requirePermission("user.sendWelcome");
  const raw = formDataToObject(formData);
  const back = safeUsersPath(raw.back);
  const input = z.object({ userId }).safeParse(raw);
  if (!input.success) fail(back, "user-invalid");
  const target = await prisma.user.findUnique({
    where: { id: input.data.userId },
    select: { id: true, email: true, name: true, role: true, disabledAt: true },
  });
  if (!target) fail(back, "user-not-found");
  const role = parseRole(target.role);
  if (target.disabledAt || (role !== "ADMIN" && role !== "OWNER")) fail(back, "welcome-not-staff");
  const result = await sendAdminWelcome({ ...target, role }, auditActor(staff), "resent");
  const notice: Record<WelcomeResult["status"], NoticeCode> = {
    sent: "welcome-sent",
    "not-configured": "welcome-off",
    failed: "welcome-failed",
    "no-email": "welcome-no-email",
  };
  done(back, notice[result.status]);
}
