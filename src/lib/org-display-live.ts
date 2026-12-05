// Lists that show organization names and logos (gift history, followed
// organizations): swaps in what's shown now (Every.org's live name for a
// linked organization, our own name if Every.org can't be reached). One
// Every.org request per distinct organization, cached up to an hour.
import { getManyOrgDetails } from "@/lib/everyorg/live";
import { everyOrgKey, orgDisplayFrom, type StoredOrgForDisplay } from "@/lib/org-display";

export async function withShownOrgs<T extends { organization: StoredOrgForDisplay }>(
  rows: readonly T[],
): Promise<(Omit<T, "organization"> & { organization: T["organization"] & { hasLogo: boolean } })[]> {
  const live = await getManyOrgDetails(rows.map((r) => everyOrgKey(r.organization)));
  return rows.map((row) => {
    const org = row.organization;
    const shown = orgDisplayFrom(org, live);
    return { ...row, organization: { ...org, name: shown.name, hasLogo: shown.hasLogo } };
  });
}
