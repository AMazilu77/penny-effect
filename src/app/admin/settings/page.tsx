// Admin settings, OWNER only (D-030): the "where we need help right now"
// list in the admin welcome, a preview of the welcome email, and whether
// email is set up. Never shows the API key.
import { Card, CardHeader } from "@/components/ui/Card";
import { requirePermission } from "@/lib/admin";
import { WELCOME_HELP_MAX, welcomeContent, welcomeEmailText } from "@/lib/admin-welcome";
import { adminContact, getWelcomeHelpText } from "@/lib/app-settings";
import { siteUrl } from "@/lib/checkout";
import { emailStatus } from "@/lib/mailer";
import { Field } from "../Field";
import { Flash } from "../Flash";
import { saveWelcomeHelp } from "./actions";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function AdminSettingsPage({ searchParams }: Props) {
  await requirePermission("settings.edit");
  const [search, help, contact] = await Promise.all([searchParams, getWelcomeHelpText(), adminContact()]);
  const email = emailStatus();
  const preview = welcomeContent({
    role: "ADMIN",
    recipientName: "Sam",
    siteUrl: siteUrl(),
    contactEmail: contact.email,
    contactName: contact.name,
    helpText: help,
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Settings</h1>
      <Flash params={search} />

      <Card>
        <CardHeader title="Where we need help right now" />
        <p className="mb-3 text-sm text-muted">
          Part of the welcome every new admin gets, by email and on their first visit to the admin area. One item per
          line. The rest of the welcome lives in the code (src/lib/admin-welcome.ts).
        </p>
        <form action={saveWelcomeHelp} className="space-y-3">
          <Field id="help" label="Items, one per line" help={`Up to ${WELCOME_HELP_MAX.toLocaleString("en-US")} characters, at most 10 items.`}>
            <textarea name="help" rows={6} required maxLength={WELCOME_HELP_MAX} defaultValue={help} className="w-full rounded-control border bg-card px-3 py-2 text-base text-fg" />
          </Field>
          <button className="rounded-control bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover">Save</button>
        </form>
      </Card>

      <Card>
        <CardHeader title="Email" />
        {email.configured ? (
          <p className="text-sm">
            Set up: welcome emails are sent from <strong>{email.from}</strong>, with replies going to{" "}
            <strong>{contact.email ?? "nobody (no owner email found)"}</strong>.
          </p>
        ) : (
          <p className="rounded-control border border-warn bg-warn-soft p-3 text-sm text-warn">
            Not set up: welcome emails aren&apos;t sent (new admins still see the welcome note in the admin area). To turn
            it on, set RESEND_API_KEY and EMAIL_FROM in Vercel; the steps are in the README under &ldquo;Email&rdquo;.
          </p>
        )}
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-link">Preview the welcome email</summary>
          <p className="mt-2 font-semibold">Subject: {preview.subject}</p>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-control border bg-inset p-3 font-sans text-sm">{welcomeEmailText(preview)}</pre>
        </details>
      </Card>
    </div>
  );
}
