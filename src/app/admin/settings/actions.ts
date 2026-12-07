"use server";
// OWNER settings (D-030): the "where we need help right now" part of the
// admin welcome. Permission checked with the role in the database; the
// change and its audit row are saved together.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/admin";
import { formDataToObject } from "@/lib/admin-orgs";
import { WELCOME_HELP_SETTING, welcomeHelpForm } from "@/lib/admin-welcome";
import { auditActor, auditRow } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export async function saveWelcomeHelp(formData: FormData) {
  const staff = await requirePermission("settings.edit");
  const input = welcomeHelpForm.safeParse(formDataToObject(formData));
  if (!input.success) redirect("/admin/settings?error=settings-invalid");
  const value = input.data.help;
  await prisma.$transaction([
    prisma.appSetting.upsert({
      where: { key: WELCOME_HELP_SETTING },
      create: { key: WELCOME_HELP_SETTING, value, updatedById: staff.userId },
      update: { value, updatedById: staff.userId },
    }),
    prisma.auditLog.create({
      data: auditRow({
        actor: auditActor(staff),
        action: "settings.changed",
        target: { type: "settings", id: WELCOME_HELP_SETTING, label: "Admin welcome: where we need help" },
        details: { value },
      }),
    }),
  ]);
  revalidatePath("/admin", "layout");
  redirect("/admin/settings?notice=settings-saved");
}
