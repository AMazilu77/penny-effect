// Sends the admin welcome email (src/lib/admin-welcome.ts) and records the
// result in the audit log. Never throws: a role change must never fail
// because of email (D-030). Server-only.
import { welcomeContent, welcomeEmailHtml, welcomeEmailText } from "@/lib/admin-welcome";
import { adminContact, getWelcomeHelpText } from "@/lib/app-settings";
import { auditRow, userLabel, type AuditEntry } from "@/lib/audit";
import { siteUrl } from "@/lib/checkout";
import { sendEmail, type SendResult } from "@/lib/mailer";
import { prisma } from "@/lib/prisma";

export type WelcomeResult = SendResult | { status: "no-email" };

export async function sendAdminWelcome(
  target: { id: string; email: string | null; name: string | null; role: "ADMIN" | "OWNER" },
  actor: AuditEntry["actor"],
  reason: "promoted" | "resent",
): Promise<WelcomeResult> {
  let result: WelcomeResult;
  try {
    if (!target.email) {
      result = { status: "no-email" };
    } else {
      const [helpText, contact] = await Promise.all([getWelcomeHelpText(), adminContact()]);
      const content = welcomeContent({
        role: target.role,
        recipientName: target.name,
        siteUrl: siteUrl(),
        contactEmail: contact.email,
        contactName: contact.name,
        helpText,
      });
      result = await sendEmail({
        to: target.email,
        subject: content.subject,
        text: welcomeEmailText(content),
        html: welcomeEmailHtml(content),
        replyTo: contact.email,
      });
    }
  } catch {
    // e.g. the settings couldn't be read. Still never fails the caller.
    result = { status: "failed", reason: "could not prepare the email" };
  }

  try {
    await prisma.auditLog.create({
      data: auditRow({
        actor,
        action: "user.welcome_email",
        target: { type: "user", id: target.id, label: userLabel(target) },
        details: { result: result.status, reason, role: target.role, ...(result.status === "failed" ? { error: result.reason } : {}) },
      }),
    });
  } catch {
    console.error("[audit] could not record a welcome email result");
  }
  return result;
}
