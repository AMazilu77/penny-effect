// The welcome for new admins (D-030): sent by email when an OWNER makes
// someone an ADMIN or OWNER, and shown on their first visit to /admin (so it
// works even if the email doesn't arrive), and always at /admin/welcome.
//
// This file is the template. Only "where we need help right now" is edited
// by an OWNER at /admin/settings (stored in AppSetting); the rest changes
// here, in code. Pure, so it's unit-tested.
import { z } from "zod";
import { BRAND_NAME } from "@/lib/brand";

/** AppSetting key for the "where we need help right now" list. */
export const WELCOME_HELP_SETTING = "admin.welcome.help";
export const WELCOME_HELP_MAX = 1500;
const HELP_ITEMS_MAX = 10;
const HELP_ITEM_MAX = 300;

/** Used until an OWNER saves their own list. */
export const DEFAULT_WELCOME_HELP = [
  "Adding organizations, especially small local nonprofits: import them from Every.org.",
  "Verifying the organizations waiting for review: check each EIN and that it's a real, active nonprofit.",
  "Posting news: real updates the organizations published themselves, each linked to its source.",
].join("\n");

/** The OWNER's edit form. One item per line; blank lines are ignored. */
export const welcomeHelpForm = z.object({
  help: z
    .string()
    .transform((v) => v.replace(/\r\n?/g, "\n").trim())
    .pipe(z.string().min(1).max(WELCOME_HELP_MAX)),
});

/** The saved text as list items: one per non-empty line, leading "-", "*" or "•" removed. */
export function helpItems(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-*•]\s*/, "").trim())
    .filter(Boolean)
    .slice(0, HELP_ITEMS_MAX)
    .map((line) => (line.length > HELP_ITEM_MAX ? `${line.slice(0, HELP_ITEM_MAX)}…` : line));
}

export type WelcomeInput = {
  role: "ADMIN" | "OWNER";
  recipientName: string | null;
  /** The site's base URL for the email's links; "" for the in-app version (relative links). */
  siteUrl: string;
  /** How to reach the owner. Null: "the person who added you". */
  contactEmail: string | null;
  contactName: string | null;
  /** The OWNER's "where we need help right now" text (AppSetting), or the default. */
  helpText: string;
};

export type WelcomeSection = { title: string; paragraphs?: string[]; items?: string[] };

export type WelcomeContent = {
  subject: string;
  greeting: string;
  intro: string;
  sections: WelcomeSection[];
  links: { label: string; href: string }[];
  contact: string;
  signOff: string;
};

export function welcomeContent(input: WelcomeInput): WelcomeContent {
  const owner = input.role === "OWNER";
  const first = input.recipientName?.trim().split(/\s+/)[0];
  const url = (path: string) => `${input.siteUrl}${path}`;
  const items = helpItems(input.helpText);

  const sections: WelcomeSection[] = [
    {
      title: "What being an admin means here",
      paragraphs: [
        "Donors trust that every organization and every update on this site is real. Admins are how we keep that promise, so here's what we ask:",
      ],
      items: [
        "Accuracy over speed. There's never a rush; a careful check matters more than a quick one.",
        "Only verify an organization after you've checked its EIN and that it's a real, active nonprofit. The verify guide walks you through it.",
        "Follow the image and news guidelines: news must be something the organization itself published, with a link to it, and images need a description, a credit and respect for the people in them.",
        "When you're unsure, leave it unverified and ask me. That's always the right call.",
      ],
    },
    {
      title: "What you can do",
      items: [
        "Add organizations and edit their details",
        "Verify organizations (and remove a verification)",
        "Post news, edit it, and unpublish it",
        "Manage regions",
        "See the list of users",
      ],
    },
    owner
      ? {
          title: "As an owner, you can also",
          items: [
            "Change people's roles",
            "Disable and re-enable accounts",
            "Delete things permanently (you'll be asked to type a confirmation)",
            "See the audit log and change the admin settings",
          ],
        }
      : {
          title: "What you can't do",
          items: [
            "Change anyone's role",
            "Delete things permanently. Hide an organization or unpublish a news item instead: nothing is lost, and it can be undone.",
          ],
        },
  ];
  if (items.length > 0) sections.push({ title: "Where we need help right now", items });

  const contactName = input.contactName?.trim() || null;
  return {
    // BRAND_NAME already starts with "The".
    subject: owner ? `You're now an owner of ${BRAND_NAME}` : `Welcome to the admin team at ${BRAND_NAME}`,
    greeting: first ? `Hi ${first},` : "Hi,",
    intro: owner
      ? `Thank you for helping run ${BRAND_NAME}. You now have owner access, which includes everything admins can do. Here's a short note on what that means.`
      : `Thank you for helping out with ${BRAND_NAME}! You now have admin access. Here's a short note on what that means, what you can do, and where help is needed most.`,
    sections,
    links: [
      { label: "The admin area", href: url("/admin") },
      { label: "How to verify a nonprofit", href: url("/admin/guide/verify") },
      { label: "Choosing images", href: url("/admin/guide/images") },
      { label: "This welcome note, any time", href: url("/admin/welcome") },
    ],
    contact: input.contactEmail
      ? `Questions, or not sure about something? Write to me at ${input.contactEmail}${input.siteUrl ? ", or just reply to this email" : ""}.`
      : "Questions, or not sure about something? Ask the person who added you as an admin.",
    signOff: contactName ? `Thanks again, ${contactName}` : `Thanks again, from everyone at ${BRAND_NAME}`,
  };
}

/** The plain-text email. */
export function welcomeEmailText(c: WelcomeContent): string {
  const parts = [c.greeting, c.intro];
  for (const s of c.sections) {
    parts.push([s.title.toUpperCase(), ...(s.paragraphs ?? []), ...(s.items ?? []).map((i) => `- ${i}`)].join("\n"));
  }
  parts.push(["LINKS", ...c.links.map((l) => `- ${l.label}: ${l.href}`)].join("\n"));
  parts.push(c.contact, c.signOff);
  return `${parts.join("\n\n")}\n`;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The HTML email: simple markup, inline styles only, every value escaped. */
export function welcomeEmailHtml(c: WelcomeContent): string {
  const p = (t: string) => `<p style="margin:0 0 12px">${escapeHtml(t)}</p>`;
  const list = (items: string[]) =>
    `<ul style="margin:0 0 12px;padding-left:20px">${items.map((i) => `<li style="margin:0 0 6px">${escapeHtml(i)}</li>`).join("")}</ul>`;
  const body = [
    p(c.greeting),
    p(c.intro),
    ...c.sections.map(
      (s) =>
        `<h2 style="font-size:16px;margin:20px 0 8px">${escapeHtml(s.title)}</h2>${(s.paragraphs ?? []).map(p).join("")}${
          s.items ? list(s.items) : ""
        }`,
    ),
    `<h2 style="font-size:16px;margin:20px 0 8px">Links</h2>`,
    `<ul style="margin:0 0 12px;padding-left:20px">${c.links
      .map((l) => `<li style="margin:0 0 6px"><a href="${escapeHtml(l.href)}" style="color:#1d4ed8">${escapeHtml(l.label)}</a></li>`)
      .join("")}</ul>`,
    p(c.contact),
    p(c.signOff),
  ].join("");
  return `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;max-width:560px;margin:0 auto;padding:16px">${body}</body></html>`;
}
