// Sending email (D-030). The app sends only the admin welcome today.
// Provider: Resend (resend.com), called through its REST API with fetch, so
// there's no SDK dependency. Configured with two server-only variables:
//   RESEND_API_KEY  the API key (secret; never NEXT_PUBLIC_, never logged)
//   EMAIL_FROM      the sender, e.g. "The Penny Effect <admin@yourdomain.org>",
//                   on a domain verified in Resend
// Without both, nothing is sent and callers get "not-configured": the
// in-app welcome on /admin covers that case.
//
// sendEmail never throws: a failed email must never undo or block the change
// that triggered it (e.g. a role change).

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Where replies go (e.g. the owner), if not the sender. */
  replyTo?: string | null;
};

export type SendResult =
  | { status: "sent" }
  | { status: "not-configured" }
  | { status: "failed"; reason: string };

type Env = Record<string, string | undefined>;

const RESEND_URL = "https://api.resend.com/emails";
const TIMEOUT_MS = 8000;

/** The sending setup, or null when email isn't configured. */
export function emailConfig(env: Env = process.env): { apiKey: string; from: string } | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  return apiKey && from ? { apiKey, from } : null;
}

/** What /admin/settings shows about email: never the key. */
export function emailStatus(env: Env = process.env): { configured: boolean; from: string | null } {
  const config = emailConfig(env);
  return { configured: config !== null, from: config?.from ?? env.EMAIL_FROM?.trim() ?? null };
}

/** A short, safe reason from Resend's error reply (its error name), or the HTTP status. */
async function failureReason(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { name?: unknown; message?: unknown };
    const name = typeof body.name === "string" ? body.name.slice(0, 60) : null;
    const message = typeof body.message === "string" ? body.message.slice(0, 160) : null;
    if (name || message) return `HTTP ${res.status}: ${[name, message].filter(Boolean).join(" - ")}`;
  } catch {
    // Not JSON: the status is enough.
  }
  return `HTTP ${res.status}`;
}

export async function sendEmail(
  message: EmailMessage,
  { env = process.env, fetchImpl = fetch }: { env?: Env; fetchImpl?: typeof fetch } = {},
): Promise<SendResult> {
  const config = emailConfig(env);
  if (!config) {
    if (env.NODE_ENV !== "production") {
      // Development without a Resend key: say so (no recipient, no content).
      console.info(`[email] not configured (RESEND_API_KEY, EMAIL_FROM): "${message.subject}" was not sent`);
    }
    return { status: "not-configured" };
  }
  try {
    const res = await fetchImpl(RESEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: config.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return { status: "sent" };
    return { status: "failed", reason: await failureReason(res) };
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return { status: "failed", reason: timedOut ? "timed out" : "network error" };
  }
}
