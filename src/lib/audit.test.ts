import { describe, expect, it } from "vitest";
import { auditActionLabel, auditActor, auditDetails, auditRow, AUDIT_ACTIONS, AUDIT_GROUPS, maskEmail, userLabel } from "@/lib/audit";

describe("auditDetails", () => {
  it("never stores anything that looks like a secret", () => {
    const safe = auditDetails({
      password: "hunter2",
      passwordHash: "$2b$...",
      apiKey: "re_123",
      token: "abc",
      sessionToken: "x",
      secret: "s",
      from: "USER",
      to: "ADMIN",
    });
    expect(safe).toEqual({ from: "USER", to: "ADMIN" });
  });

  it("keeps scalars only and cuts long text", () => {
    const safe = auditDetails({ note: "x".repeat(600), count: 2, ok: true, none: null, nested: { a: 1 } as unknown as string });
    expect(safe?.note).toHaveLength(501);
    expect(safe).toMatchObject({ count: 2, ok: true, none: null });
    expect(safe).not.toHaveProperty("nested");
  });

  it("is undefined when nothing is left", () => {
    expect(auditDetails({ password: "x" })).toBeUndefined();
    expect(auditDetails(undefined)).toBeUndefined();
  });
});

describe("labels", () => {
  it("names people by name and email, whichever exists", () => {
    expect(userLabel({ id: "u1", name: "Ada", email: "ada@x.test" })).toBe("Ada <ada@x.test>");
    expect(userLabel({ id: "u1", name: " ", email: "ada@x.test" })).toBe("ada@x.test");
    expect(userLabel({ id: "u1", name: null, email: null })).toBe("user u1");
    expect(auditActor({ userId: "u1", name: "Ada", email: null })).toEqual({ id: "u1", label: "Ada" });
  });

  it("masks a deleted person's email", () => {
    expect(maskEmail("alice@example.com")).toBe("a•••@example.com");
    expect(maskEmail("nodomain")).toBe("•••");
    expect(maskEmail(null)).toBeNull();
  });

  it("every grouped action has a label; unknown ones show as-is", () => {
    for (const list of Object.values(AUDIT_GROUPS)) for (const a of list) expect(AUDIT_ACTIONS[a]).toBeTruthy();
    expect(Object.values(AUDIT_GROUPS).flat().sort()).toEqual(Object.keys(AUDIT_ACTIONS).sort());
    expect(auditActionLabel("org.verified")).toBe("Verified organization");
    expect(auditActionLabel("something.else")).toBe("something.else");
  });
});

describe("auditRow", () => {
  it("builds the row, 'system' when there's no actor", () => {
    expect(auditRow({ actor: null, action: "news.deleted", target: { type: "news", id: "n1", label: "T" } })).toEqual({
      actorId: null,
      actorLabel: "system",
      action: "news.deleted",
      targetType: "news",
      targetId: "n1",
      targetLabel: "T",
    });
  });
});
