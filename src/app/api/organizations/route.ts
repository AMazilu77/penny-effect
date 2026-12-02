import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { VISIBLE_ORGANIZATION_WHERE } from "@/lib/organizations";
import { getManyOrgDetails } from "@/lib/everyorg/live";
import { everyOrgKey, orgDisplayFrom } from "@/lib/org-display";

// Organizations a user can choose in the donation form: only active,
// verified ones (D-012). Names and descriptions are Every.org's, fetched now
// (cached up to an hour) and never stored; ours if Every.org can't be reached.
export async function GET() {
  const rows = await prisma.organization.findMany({
    where: VISIBLE_ORGANIZATION_WHERE,
    select: { id: true, name: true, ein: true, everyOrgId: true, everyOrgSlug: true },
  });
  const live = await getManyOrgDetails(rows.map(everyOrgKey));
  const organizations = rows
    .map((o) => {
      const shown = orgDisplayFrom(o, live);
      return { id: o.id, name: shown.name, description: shown.description };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));

  return NextResponse.json({ organizations });
}
