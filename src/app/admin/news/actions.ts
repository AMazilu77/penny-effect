"use server";
// Server Actions for admin news. Same pattern as the organization actions:
// a permission check with the role in the database (requirePermission), zod
// validation, ?notice=/?error= codes. ADMINs post, edit and unpublish; only
// an OWNER deletes for good (D-030). Each change is in the audit log.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/admin";
import { auditActor, auditRow, type AuditAction } from "@/lib/audit";
import { CONFIRM_PHRASES, confirmationMatches } from "@/lib/permissions";
import {
  canPostNewsFor,
  newsFieldErrors,
  newsForm,
  normalizeText,
  type NewsFieldErrors,
  type NewsFormValues,
} from "@/lib/admin-news";
import { safeExternalUrl } from "@/lib/feed";
import { newsImageErrors, parseOgImage } from "@/lib/news-image";
import { safeFetch } from "@/lib/safe-fetch";
import { ERRORS, formDataToObject, type ErrorCode, type NoticeCode } from "@/lib/admin-orgs";
import { prisma } from "@/lib/prisma";
import { rateLimit, RULES } from "@/lib/rate-limit";
import { prismaRateLimitStore } from "@/lib/rate-limit-store";
import { z } from "zod";

const PAGE = "/admin/news";

function done(notice: NoticeCode): never {
  revalidatePath("/admin", "layout");
  revalidatePath("/feed");
  redirect(`${PAGE}?notice=${notice}`);
}

function fail(error: ErrorCode): never {
  redirect(`${PAGE}?error=${error}`);
}

export type NewsFormState = {
  values: NewsFormValues;
  errors: NewsFieldErrors;
  /** Increases on every failed attempt, so the form re-renders with the kept values. */
  attempt: number;
};

const EMPTY: NewsFormValues = { organizationId: "", title: "", content: "", sourceUrl: "", imageUrl: "", imageAlt: "" };

/**
 * Posts a news item. The source link is required: no source, no news.
 * Used with React's useActionState: on a problem it returns the admin's
 * input and one message per field, so nothing typed is lost.
 */
export async function postNews(previous: NewsFormState | undefined, formData: FormData): Promise<NewsFormState> {
  const staff = await requirePermission("news.post");
  const values: NewsFormValues = { ...EMPTY };
  for (const key of Object.keys(EMPTY) as (keyof NewsFormValues)[]) {
    const v = formData.get(key);
    values[key] = typeof v === "string" ? v : "";
  }
  const attempt = (previous?.attempt ?? 0) + 1;

  const errors = newsFieldErrors(values);
  const input = newsForm.safeParse(values);
  if (Object.keys(errors).length > 0 || !input.success) {
    // newsFieldErrors covers every rule in newsForm; the fallback is defensive.
    return { values, attempt, errors: Object.keys(errors).length > 0 ? errors : { title: ERRORS["news-invalid"] } };
  }
  const { organizationId, title, content, sourceUrl, imageUrl, imageAlt } = input.data;

  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { status: true, verifiedAt: true, name: true },
  });
  if (!org || !canPostNewsFor(org)) return { values, attempt, errors: { organizationId: ERRORS["news-org"] } };

  await prisma.$transaction(async (tx) => {
    const item = await tx.newsItem.create({
      data: { organizationId, title, content, sourceUrl, imageUrl, imageAlt },
      select: { id: true },
    });
    await tx.auditLog.create({
      data: auditRow({
        actor: auditActor(staff),
        action: "news.published",
        target: { type: "news", id: item.id, label: title },
        details: { organization: org.name, sourceUrl },
      }),
    });
  });
  done("news-posted");
}

/**
 * Reads the source page's preview image (og:image) so the admin doesn't have
 * to find it by hand. Admin-only; fetched with the SSRF rules in safe-fetch.ts.
 * Returns the image's URL, or a plain-language reason.
 */
export async function fetchPreviewImage(sourceUrl: string): Promise<{ imageUrl: string } | { error: string }> {
  const { userId } = await requirePermission("news.post");
  // Each click makes our server fetch an outside page: cap it per admin (D-018).
  const limited = await rateLimit(prismaRateLimitStore, [{ rule: RULES.fetchImageUser, identifier: userId }]);
  if (!limited.ok) return { error: "Too many image lookups. Wait a few minutes, or paste an image link yourself." };
  const url = safeExternalUrl(sourceUrl.trim());
  if (!url) return { error: "Enter the source link first (starting with https://)." };
  try {
    const page = await safeFetch(url, { maxBytes: 512 * 1024, accept: ["text/html", "application/xhtml+xml"], timeoutMs: 5000 });
    const imageUrl = parseOgImage(page.body.toString("utf8"), page.url);
    return imageUrl
      ? { imageUrl }
      : { error: "That page doesn't name a preview image. Paste an image link yourself, or post without one." };
  } catch {
    return { error: "Couldn't read that page (it may block automated visits). Paste an image link yourself, or post without one." };
  }
}

/** Replaces or removes an existing news item's image. */
export async function updateNewsImage(formData: FormData) {
  const staff = await requirePermission("news.edit");
  const raw = formDataToObject(formData);
  const id = z.string().trim().min(1).max(64).safeParse(raw.newsItemId);
  if (!id.success) fail("news-invalid");
  const remove = raw.intent === "remove";
  const imageUrl = remove ? "" : String(raw.imageUrl ?? "");
  const imageAlt = remove ? "" : String(raw.imageAlt ?? "");
  if (!remove && !imageUrl.trim()) fail("news-image-invalid");
  if (Object.keys(newsImageErrors({ imageUrl, imageAlt })).length > 0) fail("news-image-invalid");
  const item = await prisma.newsItem.findFirst({ where: { id: id.data, sourceUrl: { not: null } }, select: { title: true } });
  if (!item) fail("news-not-found");
  await prisma.$transaction([
    prisma.newsItem.updateMany({
      where: { id: id.data, sourceUrl: { not: null } },
      data: remove ? { imageUrl: null, imageAlt: null } : { imageUrl: imageUrl.trim(), imageAlt: normalizeText(imageAlt) },
    }),
    newsAudit(staff, "news.edited", id.data, item.title, { changed: remove ? "image removed" : "image" }),
  ]);
  done(remove ? "news-image-removed" : "news-image-saved");
}

function newsAudit(
  staff: Parameters<typeof auditActor>[0],
  action: AuditAction,
  id: string,
  title: string,
  details?: Record<string, string>,
) {
  return prisma.auditLog.create({
    data: auditRow({ actor: auditActor(staff), action, target: { type: "news", id, label: title }, details }),
  });
}

const newsIdForm = z.object({ newsItemId: z.string().trim().min(1).max(64) });

/** Edits a news item's title, summary and source link (same rules as posting). */
export async function editNews(formData: FormData) {
  const staff = await requirePermission("news.edit");
  const raw = formDataToObject(formData);
  const idInput = newsIdForm.safeParse(raw);
  if (!idInput.success) fail("news-invalid");
  const item = await prisma.newsItem.findFirst({
    where: { id: idInput.data.newsItemId, sourceUrl: { not: null } },
    select: { organizationId: true, title: true, imageUrl: true, imageAlt: true },
  });
  if (!item) fail("news-not-found");
  const values: NewsFormValues = {
    organizationId: item.organizationId,
    title: String(raw.title ?? ""),
    content: String(raw.content ?? ""),
    sourceUrl: String(raw.sourceUrl ?? ""),
    imageUrl: item.imageUrl ?? "",
    imageAlt: item.imageAlt ?? "",
  };
  const input = newsForm.safeParse(values);
  if (Object.keys(newsFieldErrors(values)).length > 0 || !input.success) fail("news-edit-invalid");
  const { title, content, sourceUrl } = input.data;
  await prisma.$transaction([
    prisma.newsItem.update({ where: { id: idInput.data.newsItemId }, data: { title, content, sourceUrl }, select: { id: true } }),
    newsAudit(staff, "news.edited", idInput.data.newsItemId, title, {
      changed: "text",
      ...(title !== item.title ? { previousTitle: item.title } : {}),
    }),
  ]);
  done("news-edited");
}

/** Hides a news item from the feed and organization pages, or shows it again. Nothing is deleted. */
export async function setNewsPublished(formData: FormData) {
  const staff = await requirePermission("news.unpublish");
  const input = newsIdForm.extend({ intent: z.enum(["unpublish", "republish"]) }).safeParse(formDataToObject(formData));
  if (!input.success) fail("news-invalid");
  const unpublish = input.data.intent === "unpublish";
  const item = await prisma.newsItem.findFirst({
    where: { id: input.data.newsItemId, sourceUrl: { not: null } },
    select: { title: true },
  });
  if (!item) fail("news-not-found");
  await prisma.$transaction([
    prisma.newsItem.updateMany({
      // Only a real change: unpublishing twice keeps the first date.
      where: { id: input.data.newsItemId, unpublishedAt: unpublish ? null : { not: null } },
      data: { unpublishedAt: unpublish ? new Date() : null },
    }),
    newsAudit(staff, unpublish ? "news.unpublished" : "news.republished", input.data.newsItemId, item.title),
  ]);
  done(unpublish ? "news-unpublished" : "news-republished");
}

/** Deletes a news item for good (OWNER only, typed confirmation). Admins unpublish instead. */
export async function deleteNews(formData: FormData) {
  const staff = await requirePermission("news.delete");
  const raw = formDataToObject(formData);
  const input = newsIdForm.safeParse(raw);
  if (!input.success) fail("news-invalid");
  if (!confirmationMatches(raw.confirmation, CONFIRM_PHRASES.news)) fail("news-confirm");
  // Only admin-posted items (they always have a source); the old seeded
  // placeholders are left for the Milestone 5 cleanup.
  const item = await prisma.newsItem.findFirst({
    where: { id: input.data.newsItemId, sourceUrl: { not: null } },
    select: { title: true, sourceUrl: true },
  });
  if (!item) fail("news-not-found");
  const [removed] = await prisma.$transaction([
    prisma.newsItem.deleteMany({ where: { id: input.data.newsItemId, sourceUrl: { not: null } } }),
    newsAudit(staff, "news.deleted", input.data.newsItemId, item.title, { sourceUrl: item.sourceUrl ?? "" }),
  ]);
  if (removed.count === 0) fail("news-not-found");
  done("news-deleted");
}
