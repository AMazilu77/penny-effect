import { beforeEach, describe, expect, it, vi } from "vitest";

// The welcome sender always records the result in the audit log and never
// throws, so a role change can't fail because of email (D-030).
const mocks = vi.hoisted(() => ({ sendEmail: vi.fn(), auditCreate: vi.fn(), getWelcomeHelpText: vi.fn(), adminContact: vi.fn() }));
vi.mock("@/lib/mailer", () => ({ sendEmail: mocks.sendEmail }));
vi.mock("@/lib/app-settings", () => ({ getWelcomeHelpText: mocks.getWelcomeHelpText, adminContact: mocks.adminContact }));
vi.mock("@/lib/prisma", () => ({ prisma: { auditLog: { create: mocks.auditCreate } } }));

import { sendAdminWelcome } from "@/lib/admin-welcome-send";

const target = { id: "u2", email: "sam@example.test", name: "Sam", role: "ADMIN" as const };
const actor = { id: "owner-1", label: "Olive" };

describe("sendAdminWelcome", () => {
  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockReset();
    mocks.getWelcomeHelpText.mockResolvedValue("Verify organizations");
    mocks.adminContact.mockResolvedValue({ email: "owner@example.test", name: "Olive" });
  });

  it("sends with replies to the owner and records it", async () => {
    mocks.sendEmail.mockResolvedValue({ status: "sent" });
    await expect(sendAdminWelcome(target, actor, "promoted")).resolves.toEqual({ status: "sent" });
    expect(mocks.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "sam@example.test", replyTo: "owner@example.test", subject: expect.stringMatching(/admin team/) }));
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "user.welcome_email", targetId: "u2", details: { result: "sent", reason: "promoted", role: "ADMIN" } }),
    });
  });

  it("records a failure with its reason", async () => {
    mocks.sendEmail.mockResolvedValue({ status: "failed", reason: "HTTP 403" });
    await sendAdminWelcome(target, actor, "resent");
    expect(mocks.auditCreate.mock.calls[0][0].data.details).toEqual({ result: "failed", reason: "resent", role: "ADMIN", error: "HTTP 403" });
  });

  it("never throws: not even when the settings or the audit log fail", async () => {
    mocks.getWelcomeHelpText.mockRejectedValue(new Error("db down"));
    mocks.auditCreate.mockRejectedValue(new Error("db down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(sendAdminWelcome(target, actor, "promoted")).resolves.toEqual({ status: "failed", reason: "could not prepare the email" });
    err.mockRestore();
  });

  it("skips an account without an email", async () => {
    await expect(sendAdminWelcome({ ...target, email: null }, actor, "promoted")).resolves.toEqual({ status: "no-email" });
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });
});
