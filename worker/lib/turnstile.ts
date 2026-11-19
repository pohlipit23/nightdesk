export type TurnstileResult = { ok: true } | { ok: false; reason: "missing" | "rejected" | "unavailable" };

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstile(
  token: string | undefined,
  secret: string,
  remoteIp: string | undefined,
  fetchImpl?: typeof fetch,
): Promise<TurnstileResult> {
  if (!token) return { ok: false, reason: "missing" };
  const form = new URLSearchParams({ secret, response: token });
  if (remoteIp) form.set("remoteip", remoteIp);
  try {
    const doFetch = fetchImpl ?? globalThis.fetch;
    const res = await doFetch(SITEVERIFY_URL, { method: "POST", body: form });
    if (res.status !== 200) return { ok: false, reason: "unavailable" };
    const data: unknown = await res.json();
    const success = typeof data === "object" && data !== null && (data as { success?: unknown }).success === true;
    return success ? { ok: true } : { ok: false, reason: "rejected" };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
