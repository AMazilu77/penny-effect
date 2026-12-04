"use server";
// Hides the welcome note on /admin for this admin ("Got it"). It's always
// at /admin/welcome, and shows again if they're promoted later.
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/admin";
import { prisma } from "@/lib/prisma";

export async function dismissWelcome() {
  const staff = await requirePermission("admin.access");
  await prisma.user.update({ where: { id: staff.userId }, data: { adminWelcomeDismissedAt: new Date() }, select: { id: true } });
  revalidatePath("/admin");
}
