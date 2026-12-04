import { describe, expect, it, vi } from "vitest";
import { emailConfig, emailStatus, sendEmail, type EmailMessage } from "@/lib/mailer";

const message: EmailMessage = { to: "sam@example.test", subject: "Welcome", text: "Hi", html: "<p>Hi</p>", replyTo: "owner@example.test" };
const env = { RESEND_API_KEY: "re_test_key", EMAIL_FROM: "Penny <admin@penny.example>", NODE_ENV: "test" };

describe("emailConfig / emailStatus", () => {
  it("needs both the key and the sender", () => {
    expect(emailConfig({ RESEND_API_KEY: "k" })).toBeNull();
    expect(emailConfig({ EMAIL_FROM: "a@b.c" })).toBeNull();
    expect(emailConfig(env)).toEqual({ apiKey: "re_test_key", from: "Penny <admin@penny.example>" });
  });

  it("never exposes the key", () => {
    expect(JSON.stringify(emailStatus(env))).not.toContain("re_test_key");
  });
});

describe("sendEmail", () => {
  it("without configuration, sends nothing and says so", async () => {
    const fetchImpl = vi.fn();
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await expect(sendEmail(message, { env: { NODE_ENV: "development" }, fetchImpl })).resolves.toEqual({ status: "not-configured" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(info.mock.calls.flat().join(" ")).not.toContain("sam@example.test");
    info.mockRestore();
  });

  it("posts to Resend with the key as a bearer token", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: "e1" }), { status: 200 }));
    await expect(sendEmail(message, { env, fetchImpl })).resolves.toEqual({ status: "sent" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_test_key");
    expect(JSON.parse(String(init.body))).toEqual({
      from: "Penny <admin@penny.example>",
      to: ["sam@example.test"],
      subject: "Welcome",
      text: "Hi",
      html: "<p>Hi</p>",
      reply_to: "owner@example.test",
    });
  });

  it("reports Resend's error without throwing", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ name: "validation_error", message: "domain is not verified" }), { status: 403 }));
    await expect(sendEmail(message, { env, fetchImpl })).resolves.toEqual({
      status: "failed",
      reason: "HTTP 403: validation_error - domain is not verified",
    });
  });

  it("a network failure or timeout is a failure, never a throw", async () => {
    await expect(sendEmail(message, { env, fetchImpl: vi.fn(async () => Promise.reject(new TypeError("fetch failed"))) })).resolves.toEqual({
      status: "failed",
      reason: "network error",
    });
    const timeout = Object.assign(new Error("t"), { name: "TimeoutError" });
    await expect(sendEmail(message, { env, fetchImpl: vi.fn(async () => Promise.reject(timeout)) })).resolves.toEqual({
      status: "failed",
      reason: "timed out",
    });
  });
});
