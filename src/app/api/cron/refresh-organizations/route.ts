// Weekly housekeeping, called by Vercel Cron (schedule in vercel.json;
// Vercel only runs crons on the production deployment):
//   1. Charity Navigator ratings, when CHARITY_NAVIGATOR_API_KEY is set (D-016);
//   2. deleting expired rate-limit counters (D-018).
// It no longer copies anything from Every.org: since Every.org's terms of
// 2026-12-01 we store only their id, slug and EIN, and pages fetch the rest
// when shown (src/lib/everyorg/live.ts). The path keeps its old name so the
// Vercel Cron entry doesn't change.
import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { charityNavigatorEnabled, CharityNavigatorError, createCharityNavigatorClient } from "@/lib/charity-navigator/client";
import { refreshCharityNavigator, type CnRefreshSummary, type CnStore } from "@/lib/charity-navigator/refresh";
import { VISIBLE_ORGANIZATION_WHERE } from "@/lib/organizations";
import { prisma } from "@/lib/prisma";
import { pruneRateLimits } from "@/lib/rate-limit-store";

// Never cache or prerender: every call does the work.
export const dynamic = "force-dynamic";
// Seconds Vercel lets this function run.
export const maxDuration = 60;

const cnStore: CnStore = {
  candidates: (limit) =>
    prisma.organization
      .findMany({
        where: VISIBLE_ORGANIZATION_WHERE,
        orderBy: { cnCheckedAt: { sort: "asc", nulls: "first" } },
        take: limit,
        select: { id: true, ein: true },
      })
      // VISIBLE_ORGANIZATION_WHERE guarantees an EIN; this narrows the type.
      .then((orgs) => orgs.flatMap((o) => (o.ein ? [{ id: o.id, ein: o.ein }] : []))),
  async save(id, data) {
    await prisma.organization.update({ where: { id }, data, select: { id: true } });
  },
};

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let charityNavigator: CnRefreshSummary | "not configured" = "not configured";
  if (charityNavigatorEnabled()) {
    try {
      charityNavigator = await refreshCharityNavigator({ store: cnStore, client: createCharityNavigatorClient(), timeBudgetMs: 45_000 });
      // Counts only, never organization data; visible in Vercel's function logs.
      console.log("[cn-refresh]", JSON.stringify(charityNavigator));
    } catch (error) {
      // Report the failure without failing the run, so the pruning below still happens.
      console.error("[cn-refresh] failed:", error instanceof CharityNavigatorError ? error.message : "unexpected error");
      charityNavigator = { checked: 0, updated: 0, noRating: 0, failed: 1, stoppedEarly: "failures" };
    }
  }
  // Housekeeping: drop rate-limit counters whose window has ended (D-018).
  let rateLimitRowsPruned: number | "failed" = "failed";
  try {
    rateLimitRowsPruned = await pruneRateLimits();
  } catch {
    console.error("[rate-limit-prune] failed");
  }
  return NextResponse.json({ charityNavigator, rateLimitRowsPruned });
}
