// The admin welcome (src/lib/admin-welcome.ts) as a page section: the same
// content as the email, with links inside the site.
import Link from "next/link";
import type { WelcomeContent } from "@/lib/admin-welcome";

export function WelcomeNote({ content, headingLevel = 2 }: { content: WelcomeContent; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className="space-y-4">
      <p className="font-medium">{content.greeting}</p>
      <p>{content.intro}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {content.sections.map((s) => (
          <div key={s.title} className="space-y-2">
            <H className="font-semibold text-heading">{s.title}</H>
            {s.paragraphs?.map((p) => (
              <p key={p}>{p}</p>
            ))}
            {s.items && (
              <ul className="list-disc space-y-1 ps-5">
                {s.items.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <H className="font-semibold text-heading">Links</H>
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {content.links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="font-medium text-link underline">
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <p>{content.contact}</p>
      <p>{content.signOff}</p>
    </div>
  );
}
