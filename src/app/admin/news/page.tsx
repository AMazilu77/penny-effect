// Post news from organizations, each linked to where they published it.
import Link from "next/link";
import { requirePermission } from "@/lib/admin";
import { safeExternalUrl } from "@/lib/feed";
import { prisma } from "@/lib/prisma";
import { Flash } from "../Flash";
import { deleteNews, editNews, setNewsPublished, updateNewsImage } from "./actions";
import { NEWS_LIMITS } from "@/lib/admin-news";
import { can, CONFIRM_PHRASES } from "@/lib/permissions";
import { NewsForm } from "./NewsForm";
import { LocalTime } from "@/components/ui/LocalTime";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const field = "w-full rounded-control border bg-card px-3 py-2 text-base text-fg";
const button = "inline-flex items-center justify-center gap-2 rounded-control border bg-card px-3 py-1.5 text-sm font-semibold text-fg hover:bg-inset";

export default async function AdminNewsPage({ searchParams }: Props) {
  const staff = await requirePermission("news.post");
  const params = await searchParams;
  const canDelete = can({ id: staff.userId, role: staff.role, disabled: false }, "news.delete");

  const [orgs, items, unsourced] = await Promise.all([
    prisma.organization.findMany({
      where: { status: "ACTIVE", verifiedAt: { not: null } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.newsItem.findMany({
      where: { sourceUrl: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        title: true,
        content: true,
        sourceUrl: true,
        imageUrl: true,
        imageAlt: true,
        createdAt: true,
        unpublishedAt: true,
        organization: { select: { name: true } },
      },
    }),
    prisma.newsItem.count({ where: { sourceUrl: null } }),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">News</h1>
      <Flash params={params} />

      <section className="space-y-3 rounded-card border bg-card p-(--space-card) shadow-sm">
        <h2 className="font-semibold">Post an update</h2>
        <p className="text-sm text-muted">
          Only post what the organization itself published, and link to it. Donors who follow the organization&apos;s
          causes see it in their feed with your title, your summary and a link to the original.
        </p>
        {orgs.length === 0 ? (
          <p className="text-sm text-warn">No active, verified organizations yet. Verify one first.</p>
        ) : (
          <NewsForm orgs={orgs} />
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Posted ({items.length})</h2>
        <p className="text-sm text-muted">
          Unpublish hides an item from the feed and the organization&apos;s page without deleting it; you can publish it again.
        </p>
        <ul className="divide-y rounded-card border bg-card shadow-sm">
          {items.map((item) => {
            const href = safeExternalUrl(item.sourceUrl);
            return (
              <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 p-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium">
                    {item.title}
                    {item.unpublishedAt && (
                      <span className="ms-2 rounded-full border bg-inset px-2 py-0.5 text-xs font-semibold text-muted">Unpublished</span>
                    )}
                  </div>
                  <div className="text-sm text-muted">
                    {item.organization.name} · <LocalTime value={item.createdAt} />
                    {href && (
                      <>
                        {" · "}
                        <a href={href} target="_blank" rel="noopener noreferrer" className="text-link underline">
                          source
                        </a>
                      </>
                    )}
                  </div>
                </div>
                <form action={setNewsPublished}>
                  <input type="hidden" name="newsItemId" value={item.id} />
                  <input type="hidden" name="intent" value={item.unpublishedAt ? "republish" : "unpublish"} />
                  <button className={button}>{item.unpublishedAt ? "Publish again" : "Unpublish"}</button>
                </form>
                <details className="w-full">
                  <summary className="cursor-pointer text-sm font-semibold text-link">Edit text</summary>
                  <form action={editNews} className="mt-2 space-y-2">
                    <input type="hidden" name="newsItemId" value={item.id} />
                    <label className="block space-y-1 text-sm">
                      <span className="font-semibold text-heading">Title ({NEWS_LIMITS.title.min}–{NEWS_LIMITS.title.max} characters)</span>
                      <input name="title" defaultValue={item.title} required maxLength={NEWS_LIMITS.title.max} className={field} />
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="font-semibold text-heading">
                        Summary ({NEWS_LIMITS.content.min}–{NEWS_LIMITS.content.max.toLocaleString("en-US")} characters)
                      </span>
                      <textarea name="content" defaultValue={item.content} required rows={4} className={field} />
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="font-semibold text-heading">Source link</span>
                      <input name="sourceUrl" type="url" defaultValue={item.sourceUrl ?? ""} required className={field} />
                    </label>
                    <button className={button}>Save changes</button>
                  </form>
                </details>
                <details className="w-full">
                  <summary className="cursor-pointer text-sm font-semibold text-link">
                    {item.imageUrl ? "Replace or remove image" : "Add an image"}
                  </summary>
                  <p className="mt-2 text-sm">
                    Before choosing one, read{" "}
                    <Link href="/admin/guide/images" className="font-medium text-link underline">
                      Choosing images
                    </Link>
                    .
                  </p>
                  <form action={updateNewsImage} className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
                    <input type="hidden" name="newsItemId" value={item.id} />
                    <label className="space-y-1 text-sm">
                      <span className="font-semibold text-heading">Image link</span>
                      <input name="imageUrl" type="url" defaultValue={item.imageUrl ?? ""} className={field} />
                    </label>
                    <label className="space-y-1 text-sm">
                      <span className="font-semibold text-heading">Image description (5–200 characters)</span>
                      <input name="imageAlt" defaultValue={item.imageAlt ?? ""} maxLength={200} className={field} />
                    </label>
                    <button name="intent" value="save" className={button}>
                      Save image
                    </button>
                    {item.imageUrl && (
                      <button name="intent" value="remove" formNoValidate className={button}>
                        Remove image
                      </button>
                    )}
                  </form>
                </details>
                {canDelete && (
                  <details className="w-full">
                    <summary className="cursor-pointer text-sm font-semibold text-danger">Delete permanently (owner)</summary>
                    <form action={deleteNews} className="mt-2 flex flex-wrap items-end gap-2">
                      <input type="hidden" name="newsItemId" value={item.id} />
                      <label className="space-y-1 text-sm">
                        <span className="font-semibold text-heading">Type “{CONFIRM_PHRASES.news}”</span>
                        <input name="confirmation" autoComplete="off" required className={field} />
                      </label>
                      <button className="rounded-control border border-danger bg-danger-soft px-3 py-1.5 text-sm font-semibold text-danger">Delete</button>
                    </form>
                  </details>
                )}
              </li>
            );
          })}
          {items.length === 0 && <li className="p-3 text-muted">Nothing posted yet.</li>}
        </ul>
        {unsourced > 0 && (
          <p className="text-sm text-muted">
            {unsourced} old placeholder items without a source are hidden from the feed and will be deleted in the
            Milestone 5 cleanup.
          </p>
        )}
      </section>
    </div>
  );
}
