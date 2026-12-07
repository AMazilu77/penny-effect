import { beforeEach, describe, expect, it, vi } from "vitest";

// News permissions (D-030): ADMINs post, edit and unpublish; only an OWNER
// deletes for good. requirePermission is the real rule set over a spy.
const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
  findFirst: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  deleteMany: vi.fn(),
  auditCreate: vi.fn(),
}));
vi.mock("@/lib/admin", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    newsItem: { findFirst: mocks.findFirst, update: mocks.update, updateMany: mocks.updateMany, deleteMany: mocks.deleteMany },
    auditLog: { create: mocks.auditCreate },
    $transaction: (ops: unknown[]) => Promise.all(ops),
  },
}));

import { can, type Action, type Role } from "@/lib/permissions";
import { deleteNews, editNews, setNewsPublished } from "./actions";

function actAs(role: Role) {
  mocks.requirePermission.mockImplementation(async (action: Action) => {
    if (!can({ id: "staff-1", role, disabled: false }, action)) throw new Error("NEXT_NOT_FOUND");
    return { userId: "staff-1", role, name: "Ada", email: "ada@example.test" };
  });
}

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const item = { title: "Food bank opens a second pantry", organizationId: "org1", imageUrl: null, imageAlt: null, sourceUrl: "https://example.org/news" };

describe("news actions", () => {
  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockReset();
    mocks.findFirst.mockResolvedValue(item);
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.deleteMany.mockResolvedValue({ count: 1 });
    actAs("ADMIN");
  });

  it("an ADMIN unpublishes (nothing deleted) and it's recorded", async () => {
    await expect(setNewsPublished(form({ newsItemId: "n1", intent: "unpublish" }))).rejects.toThrow("notice=news-unpublished");
    expect(mocks.updateMany).toHaveBeenCalledWith({ where: { id: "n1", unpublishedAt: null }, data: { unpublishedAt: expect.any(Date) } });
    expect(mocks.deleteMany).not.toHaveBeenCalled();
    expect(mocks.auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "news.unpublished", targetId: "n1" }) });
  });

  it("an ADMIN publishes it again", async () => {
    await expect(setNewsPublished(form({ newsItemId: "n1", intent: "republish" }))).rejects.toThrow("notice=news-republished");
    expect(mocks.updateMany).toHaveBeenCalledWith({ where: { id: "n1", unpublishedAt: { not: null } }, data: { unpublishedAt: null } });
    expect(mocks.auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "news.republished" }) });
  });

  it("an ADMIN edits text with the posting rules", async () => {
    const fields = { newsItemId: "n1", title: "Food bank opens a third pantry", content: "It opened on Monday in Lake Worth.", sourceUrl: "https://example.org/news/2" };
    await expect(editNews(form(fields))).rejects.toThrow("notice=news-edited");
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "n1" },
      data: { title: fields.title, content: fields.content, sourceUrl: fields.sourceUrl },
      select: { id: true },
    });
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "news.edited", details: { changed: "text", previousTitle: item.title } }),
    });
  });

  it("an edit without a real source link isn't saved", async () => {
    await expect(editNews(form({ newsItemId: "n1", title: "A title", content: "A long enough summary.", sourceUrl: "javascript:alert(1)" }))).rejects.toThrow(
      "error=news-edit-invalid",
    );
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("an ADMIN can't delete news for good", async () => {
    await expect(deleteNews(form({ newsItemId: "n1", confirmation: "delete this news item" }))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.deleteMany).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it("an OWNER deletes with the typed confirmation, and it's recorded", async () => {
    actAs("OWNER");
    await expect(deleteNews(form({ newsItemId: "n1", confirmation: "nope" }))).rejects.toThrow("error=news-confirm");
    expect(mocks.deleteMany).not.toHaveBeenCalled();
    await expect(deleteNews(form({ newsItemId: "n1", confirmation: "Delete this news item" }))).rejects.toThrow("notice=news-deleted");
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { id: "n1", sourceUrl: { not: null } } });
    expect(mocks.auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "news.deleted", targetLabel: item.title }) });
  });

  it("a regular user can do none of it", async () => {
    actAs("USER");
    await expect(setNewsPublished(form({ newsItemId: "n1", intent: "unpublish" }))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(editNews(form({ newsItemId: "n1" }))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
