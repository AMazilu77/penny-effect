// An organization's logo or cover image, by our org id. Only for
// organizations donors can see. For an organization linked to Every.org the
// image URL comes from Every.org's API when asked (cached up to
// EVERYORG_CACHE_SECONDS), never from our database (Every.org's terms,
// 2026-12-01); for one entered by an admin, from the logo URL they entered.
import { notFound, serveStoredImage } from "@/lib/media";
import { everyOrgCacheSeconds } from "@/lib/everyorg/config";
import { getOrgDetails } from "@/lib/everyorg/live";
import { everyOrgKey, orgImageUrl } from "@/lib/org-display";
import { VISIBLE_ORGANIZATION_WHERE } from "@/lib/organizations";
import { prisma } from "@/lib/prisma";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; kind: string }> }) {
  const { id, kind } = await params;
  if (!/^[a-z0-9]{10,40}$/i.test(id) || (kind !== "logo" && kind !== "cover")) return notFound();
  const org = await prisma.organization.findFirst({
    where: { id, ...VISIBLE_ORGANIZATION_WHERE },
    select: { name: true, ein: true, everyOrgId: true, everyOrgSlug: true, logoUrl: true },
  });
  if (!org) return notFound();
  const key = everyOrgKey(org);
  const live = key ? await getOrgDetails(key) : undefined;
  const url = orgImageUrl(org, live, kind);
  return serveStoredImage(url, key ? everyOrgCacheSeconds() : undefined);
}
