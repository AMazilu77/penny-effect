import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JWT } from "next-auth/jwt";

// NextAuth's callbacks with the database and bcrypt replaced by spies:
// disabled accounts can't sign in (password or Google), and an existing
// session ends or changes role on the next read (D-030).
const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  compare: vi.fn(),
  findUserIdByEmail: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.findUnique, updateMany: mocks.updateMany } } }));
vi.mock("bcrypt", () => ({ compare: mocks.compare }));
vi.mock("@/lib/user-lookup", () => ({ findUserIdByEmail: mocks.findUserIdByEmail }));
vi.mock("@/lib/rate-limit-store", () => ({ prismaRateLimitStore: {} }));
vi.mock("@/lib/rate-limit", async (orig) => ({
  ...(await orig<typeof import("@/lib/rate-limit")>()),
  rateLimit: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@next-auth/prisma-adapter", () => ({ PrismaAdapter: () => ({}) }));

import { authOptions } from "@/lib/auth";
import { SessionEndedError } from "@/lib/session-guard";

type Authorize = (c: Record<string, string>, req: unknown) => Promise<unknown>;
const credentials = authOptions.providers.find((p) => p.id === "credentials") as unknown as { options: { authorize: Authorize } };
const authorize = (email: string, password: string) => credentials.options.authorize({ email, password }, { headers: {} });
const cb = authOptions.callbacks!;

const row = { id: "u1", email: "ada@example.test", name: "Ada", role: "ADMIN", passwordHash: "hash", disabledAt: null as Date | null };

describe("password sign-in", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findUserIdByEmail.mockResolvedValue("u1");
    mocks.compare.mockResolvedValue(true);
  });

  it("signs in an enabled account", async () => {
    mocks.findUnique.mockResolvedValue(row);
    await expect(authorize("ada@example.test", "pw")).resolves.toMatchObject({ id: "u1", role: "ADMIN" });
  });

  it("refuses a disabled account with AccountDisabled, after checking the password", async () => {
    mocks.findUnique.mockResolvedValue({ ...row, disabledAt: new Date() });
    await expect(authorize("ada@example.test", "pw")).rejects.toThrow("AccountDisabled");
    // A wrong password on a disabled account looks like any wrong password.
    mocks.compare.mockResolvedValue(false);
    await expect(authorize("ada@example.test", "nope")).resolves.toBeNull();
  });
});

describe("signIn callback", () => {
  beforeEach(() => vi.clearAllMocks());
  const google = { provider: "google", type: "oauth", providerAccountId: "g1" } as const;

  it("refuses Google sign-in to a disabled account", async () => {
    mocks.findUnique.mockResolvedValue({ disabledAt: new Date() });
    const result = await cb.signIn!({ user: { id: "u1" }, account: google, profile: { email_verified: true } } as never);
    expect(result).toBe("/signin?error=AccountDisabled");
  });

  it("allows Google sign-in to an enabled account, and a first Google sign-in", async () => {
    mocks.findUnique.mockResolvedValueOnce({ disabledAt: null }).mockResolvedValueOnce(null);
    expect(await cb.signIn!({ user: { id: "u1" }, account: google, profile: { email_verified: true } } as never)).toBe(true);
    expect(await cb.signIn!({ user: { id: "google-sub" }, account: google, profile: { email_verified: true } } as never)).toBe(true);
  });

  it("still refuses Google emails Google hasn't verified", async () => {
    expect(await cb.signIn!({ user: { id: "u1" }, account: google, profile: { email_verified: false } } as never)).toBe(false);
  });
});

describe("jwt callback (every session read)", () => {
  beforeEach(() => vi.clearAllMocks());
  const jwt = (token: JWT, user?: unknown) => cb.jwt!({ token, user, account: null } as never);

  it("copies the id and role at sign-in", async () => {
    await expect(jwt({}, { id: "u1", role: "OWNER" })).resolves.toMatchObject({ id: "u1", role: "OWNER" });
  });

  it("refreshes the role from the database: a demoted admin's token says USER on the next read", async () => {
    mocks.findUnique.mockResolvedValue({ role: "USER", disabledAt: null });
    await expect(jwt({ id: "u1", role: "ADMIN" })).resolves.toMatchObject({ role: "USER" });
  });

  it("ends the session of a disabled or deleted account", async () => {
    mocks.findUnique.mockResolvedValueOnce({ role: "ADMIN", disabledAt: new Date() });
    await expect(jwt({ id: "u1-disabled", role: "ADMIN" })).rejects.toBeInstanceOf(SessionEndedError);
    mocks.findUnique.mockResolvedValueOnce(null);
    await expect(jwt({ id: "u1-deleted", role: "USER" })).rejects.toBeInstanceOf(SessionEndedError);
  });
});

describe("sign-in event", () => {
  it("records the last sign-in, and never fails the sign-in", async () => {
    mocks.updateMany.mockRejectedValueOnce(new Error("db down"));
    await expect(authOptions.events!.signIn!({ user: { id: "u1" } } as never)).resolves.toBeUndefined();
    expect(mocks.updateMany).toHaveBeenCalledWith({ where: { id: "u1" }, data: { lastSignInAt: expect.any(Date) } });
  });
});
