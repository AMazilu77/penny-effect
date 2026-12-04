import { beforeEach, describe, expect, it, vi } from "vitest";

// requirePermission with the real permission rules, and the session and
// database replaced by spies. The point: the role that counts is the one in
// the database on each call, never the one in the sign-in token.
const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  findUnique: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.getServerSession }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, notFound: mocks.notFound }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.findUnique } } }));

import { requirePermission, requirePermissionApi } from "@/lib/admin";

const user = (role: string, disabledAt: Date | null = null) => ({ role, disabledAt, name: "Ada", email: "ada@example.test" });

describe("requirePermission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The sign-in token still says ADMIN throughout.
    mocks.getServerSession.mockResolvedValue({ user: { id: "u1", role: "ADMIN" } });
  });

  it("lets an admin in and returns who they are", async () => {
    mocks.findUnique.mockResolvedValue(user("ADMIN"));
    await expect(requirePermission("org.verify")).resolves.toEqual({ userId: "u1", role: "ADMIN", name: "Ada", email: "ada@example.test" });
    expect(mocks.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "u1" } }));
  });

  it("a demotion takes effect on the very next call, though the token still says ADMIN", async () => {
    mocks.findUnique.mockResolvedValueOnce(user("ADMIN")).mockResolvedValueOnce(user("USER"));
    await expect(requirePermission("org.verify")).resolves.toMatchObject({ role: "ADMIN" });
    await expect(requirePermission("org.verify")).rejects.toThrow("NOT_FOUND");
  });

  it("an OWNER demoted to ADMIN loses OWNER-only actions at once", async () => {
    mocks.findUnique.mockResolvedValueOnce(user("OWNER")).mockResolvedValueOnce(user("ADMIN"));
    await expect(requirePermission("user.changeRole")).resolves.toMatchObject({ role: "OWNER" });
    await expect(requirePermission("user.changeRole")).rejects.toThrow("NOT_FOUND");
  });

  it("a promotion takes effect at once too", async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: "u1", role: "USER" } });
    mocks.findUnique.mockResolvedValue(user("ADMIN"));
    await expect(requirePermission("admin.access")).resolves.toMatchObject({ role: "ADMIN" });
  });

  it("a disabled admin is turned away", async () => {
    mocks.findUnique.mockResolvedValue(user("ADMIN", new Date()));
    await expect(requirePermission("admin.access")).rejects.toThrow("NOT_FOUND");
  });

  it("an ADMIN can't open OWNER-only pages or run OWNER-only actions", async () => {
    mocks.findUnique.mockResolvedValue(user("ADMIN"));
    for (const action of ["audit.view", "settings.edit", "user.delete", "news.delete", "org.delete"] as const) {
      await expect(requirePermission(action)).rejects.toThrow("NOT_FOUND");
    }
  });

  it("sends signed-out visitors to sign in", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    await expect(requirePermission("admin.access")).rejects.toThrow("REDIRECT /signin");
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });
});

describe("requirePermissionApi", () => {
  beforeEach(() => vi.clearAllMocks());

  it("answers 401 signed out, 403 without the permission, and the staff member otherwise", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    expect(((await requirePermissionApi("org.verify")) as Response).status).toBe(401);

    mocks.getServerSession.mockResolvedValue({ user: { id: "u1", role: "ADMIN" } });
    mocks.findUnique.mockResolvedValue(user("USER"));
    expect(((await requirePermissionApi("org.verify")) as Response).status).toBe(403);
    mocks.findUnique.mockResolvedValue(user("ADMIN"));
    expect(((await requirePermissionApi("audit.view")) as Response).status).toBe(403);
    await expect(requirePermissionApi("org.verify")).resolves.toMatchObject({ userId: "u1", role: "ADMIN" });
  });
});
