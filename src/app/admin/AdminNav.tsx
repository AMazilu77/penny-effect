"use client";
// The admin area's tabs, with the current one marked. OWNER-only tabs are
// shown to OWNERs only; their pages check the role on the server too.
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/admin", label: "Overview", exact: true, ownerOnly: false },
  { href: "/admin/organizations", label: "Organizations", exact: false, ownerOnly: false },
  { href: "/admin/organizations/import", label: "Import from Every.org", exact: true, ownerOnly: false },
  { href: "/admin/news", label: "News", exact: false, ownerOnly: false },
  { href: "/admin/regions", label: "Regions", exact: false, ownerOnly: false },
  { href: "/admin/users", label: "Users", exact: false, ownerOnly: false },
  { href: "/admin/guide/verify", label: "How to verify", exact: true, ownerOnly: false },
  { href: "/admin/guide/images", label: "Choosing images", exact: true, ownerOnly: false },
  { href: "/admin/audit", label: "Audit log", exact: false, ownerOnly: true },
  { href: "/admin/settings", label: "Settings", exact: false, ownerOnly: true },
];

export function AdminNav({ isOwner }: { isOwner: boolean }) {
  const pathname = usePathname();
  const isActive = (href: string, exact: boolean) =>
    exact ? pathname === href : (pathname === href || pathname.startsWith(`${href}/`)) && pathname !== "/admin/organizations/import";
  return (
    <nav aria-label="Admin" className="flex flex-wrap gap-2">
      {NAV.filter((item) => isOwner || !item.ownerOnly).map((item) => {
        const active = isActive(item.href, item.exact);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-control border px-3 py-1.5 text-sm font-semibold ${
              active ? "border-primary bg-primary text-on-primary" : "bg-card text-fg hover:bg-inset"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
