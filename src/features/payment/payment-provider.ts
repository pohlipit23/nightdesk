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
  document: Document;
}

const browserHandoff = (): HandoffEnv => ({ assign: (url) => window.location.assign(url), document });

// A hosted checkout lives on the web; anything else (javascript:, data:) is never followed.
function webUrl(value: string, base: string): string | null {
  try {
    const url = new URL(value, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Hands the guest to the provider's checkout: a redirect, or a form posted to it. The page never sees card data; the
 * provider's own page collects it. Returns false when there is nothing to follow (unavailable, or not a web URL).
 */
export function followPaymentStart(start: PaymentStart, env: HandoffEnv = browserHandoff()): boolean {
  const base = env.document.baseURI;
  if (start.kind === "redirect") {
    const url = webUrl(start.url, base);
    if (url !== null) env.assign(url);
    return url !== null;
  }
  if (start.kind === "form") {
    const action = webUrl(start.action, base);
    if (action === null) return false;
    const form = env.document.createElement("form");
    form.method = start.method;
    form.action = action;
    form.hidden = true;
    for (const [name, value] of Object.entries(start.fields)) {
      const input = env.document.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = value;
      form.append(input);
    }
    env.document.body.append(form);
    form.submit();
    return true;
  }
  return false;
}
