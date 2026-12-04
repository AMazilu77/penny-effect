// Admin settings stored in the database (AppSetting, D-030) and who admins
// should contact. Server-only.
import { DEFAULT_WELCOME_HELP, WELCOME_HELP_SETTING } from "@/lib/admin-welcome";
import { prisma } from "@/lib/prisma";

/** The OWNER's "where we need help right now" text, or the default until one is saved. */
export async function getWelcomeHelpText(): Promise<string> {
  const row = await prisma.appSetting.findUnique({ where: { key: WELCOME_HELP_SETTING }, select: { value: true } });
  return row?.value ?? DEFAULT_WELCOME_HELP;
}

/**
 * Who admins should write to: ADMIN_CONTACT_EMAIL (and ADMIN_CONTACT_NAME)
 * if set, otherwise the first enabled OWNER's account. Null when neither
 * exists (e.g. before the first OWNER is set).
 */
export async function adminContact(): Promise<{ email: string | null; name: string | null }> {
  const email = process.env.ADMIN_CONTACT_EMAIL?.trim();
  if (email) return { email, name: process.env.ADMIN_CONTACT_NAME?.trim() || null };
  const owner = await prisma.user.findFirst({
    where: { role: "OWNER", disabledAt: null },
    orderBy: { createdAt: "asc" },
    select: { email: true, name: true },
  });
  return { email: owner?.email ?? null, name: owner?.name ?? null };
}
