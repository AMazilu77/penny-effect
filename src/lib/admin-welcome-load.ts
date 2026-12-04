// The welcome content for the signed-in admin, as shown in the site
// (relative links). Server-only.
import { welcomeContent, type WelcomeContent } from "@/lib/admin-welcome";
import { adminContact, getWelcomeHelpText } from "@/lib/app-settings";
import type { Staff } from "@/lib/admin";

export async function welcomeFor(staff: Staff, helpText?: string): Promise<WelcomeContent> {
  const [help, contact] = await Promise.all([helpText ?? getWelcomeHelpText(), adminContact()]);
  return welcomeContent({
    role: staff.role === "OWNER" ? "OWNER" : "ADMIN",
    recipientName: staff.name,
    siteUrl: "",
    contactEmail: contact.email,
    contactName: contact.name,
    helpText: help,
  });
}
