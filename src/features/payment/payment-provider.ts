// The payment seam (R06.8.5). The page asks `getPaymentProvider()` once and never imports a concrete provider,
// so phase 2 adds a provider file and changes only this factory. Phase 1 has no payment provider: nothing on the
// page collects or sends card data.
import type { StayView } from "../../../shared/schemas/stay";
import { noopPaymentProvider } from "./noop-payment-provider";

/** How a provider hands the guest over to pay. Phase 1 only ever answers `unavailable`. */
export type PaymentStart =
  | { kind: "redirect"; url: string }
  | { kind: "form"; action: string; method: "GET" | "POST"; fields: Record<string, string> }
  | { kind: "unavailable" };

export interface PaymentProvider {
  id: string;
  /** False while payment cannot be taken: the Pay control stays present but inactive (R06.8.4). */
  isAvailable(): boolean;
  begin(stay: StayView): Promise<PaymentStart>;
}

/** The one factory. Phase 1 returns the provider that takes nothing. */
export function getPaymentProvider(): PaymentProvider {
  return noopPaymentProvider;
}

export interface HandoffEnv {
  assign(url: string): void;
}

const browserHandoff: HandoffEnv = { assign: (url) => window.location.assign(url) };

/**
 * Hands the guest to the provider's hosted checkout, where the provider's own page collects the card; this app never
 * sees card data. Phase 1 follows only an HTTPS redirect. A form handoff, and the allowlist of checkout origins with
 * the matching CSP `form-action` entry, are phase 2 work with the real provider. Returns false when nothing was
 * followed, so the caller can say so.
 */
export function followPaymentStart(start: PaymentStart, env: HandoffEnv = browserHandoff): boolean {
  if (start.kind !== "redirect") return false;
  let url: URL;
  try {
    url = new URL(start.url);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  env.assign(url.href);
  return true;
}
