export type TurnstileResult =
  | { ok: true }
  | { ok: false; reason: "missing" | "rejected" | "unavailable" | "hostname_mismatch" | "action_mismatch" };
export interface TurnstileExpectation {
  hostname: string;
  action: string;
}
export { SESSION_ACTION } from "../../shared/turnstile";
const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
// Cloudflare's published test secrets always answer hostname "example.com" and no action, so they cannot satisfy a check.
export function isTestSecret(secret: string): boolean {
  return /^[123]x0+AA$/.test(secret);
}
export async function verifyTurnstile(
  token: string | undefined,
  secret: string,
  remoteIp: string | undefined,
  fetchImpl?: typeof fetch,
  expect?: TurnstileExpectation,
): Promise<TurnstileResult> {
  if (!token) return { ok: false, reason: "missing" };
  const form = new URLSearchParams({ secret, response: token });
  if (remoteIp) form.set("remoteip", remoteIp);
  try {
    const doFetch = fetchImpl ?? globalThis.fetch;
    const res = await doFetch(SITEVERIFY_URL, { method: "POST", body: form });
    if (res.status !== 200) return { ok: false, reason: "unavailable" };
    const data: unknown = await res.json();
    if (typeof data !== "object" || data === null) return { ok: false, reason: "rejected" };
    const body = data as { success?: unknown; hostname?: unknown; action?: unknown; "error-codes"?: unknown };
    if (body.success !== true) {
      const codes = body["error-codes"];
      return { ok: false, reason: Array.isArray(codes) && codes.includes("internal-error") ? "unavailable" : "rejected" };
    }
    if (expect && !isTestSecret(secret)) {
      if (body.hostname !== expect.hostname) return { ok: false, reason: "hostname_mismatch" };
      if (body.action !== expect.action) return { ok: false, reason: "action_mismatch" };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
