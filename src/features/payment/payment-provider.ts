// The payment seam (R06.8.5). The page asks `getPaymentProvider(view)` once and never imports a concrete provider,
// so a new provider adds a file and changes only this factory. The mode comes from the stay itself (`view.payment.mode`,
// set by the Worker's PAYMENT_PROVIDER): nothing on the page collects or sends card data.
import { isCheckoutUrl, type StayView } from "../../../shared/schemas/stay";
import { noopPaymentProvider } from "./noop-payment-provider";
import { stripeTestPaymentProvider } from "./stripe-test-payment-provider";
import { testBalancePaymentProvider } from "./test-balance-payment-provider";

/** How a provider hands the guest over to pay. */
export type PaymentStart =
  | { kind: "redirect"; url: string }
  | { kind: "form"; action: string; method: "GET" | "POST"; fields: Record<string, string> }
  /** An in-app move to one of the app's own pages (the booking has started on the Worker; no card, no third party). */
  | { kind: "route"; path: string }
  | { kind: "unavailable" };

export interface PaymentProvider {
  id: string;
  /** False while payment cannot be taken: the Pay control stays present but inactive (R06.8.4). */
  isAvailable(): boolean;
  begin(stay: StayView): Promise<PaymentStart>;
}

/** The one factory (R08.6.1). `none` is the provider that takes nothing: Pay stays inactive and the demo skip shows. */
export function getPaymentProvider(view: StayView): PaymentProvider {
  switch (view.payment.mode) {
    case "test-balance":
      return testBalancePaymentProvider;
    case "stripe-test":
      return stripeTestPaymentProvider;
    case "none":
      return noopPaymentProvider;
  }
}

export interface HandoffEnv {
  assign(url: string): void;
  /** Moves inside the app (the router's navigate). Absent where the caller has no router: a route start is then not followed. */
  navigate?(path: string): void;
}

const browserHandoff: HandoffEnv = { assign: (url) => window.location.assign(url) };

// The in-app pages a payment may hand over to: one confirmation page, whose id is one escaped path segment.
const IN_APP_PATH = /^\/confirmation\/(?!\.{1,2}$)[^/?#\\]+$/;

/**
 * Hands the guest to the provider's next step. A hosted checkout is a redirect, where the provider's own page collects
 * the card; this app never sees card data. Only the one checkout origin is followed (R08.6.4): exactly
 * `https://checkout.stripe.com`, so a look-alike host, another scheme, a port or credentials in the address are not.
 * The page is left by a top-level navigation, which the CSP's `connect-src`, `img-src` and `form-action` do not govern.
 * A route start moves inside the app, and only to the confirmation page. A form handoff is not followed by any
 * provider. Returns false when nothing was followed, so the caller can say so.
 */
export function followPaymentStart(start: PaymentStart, env: HandoffEnv = browserHandoff): boolean {
  if (start.kind === "route") {
    if (env.navigate === undefined || !IN_APP_PATH.test(start.path)) return false;
    env.navigate(start.path);
    return true;
  }
  if (start.kind !== "redirect" || !isCheckoutUrl(start.url)) return false;
  env.assign(new URL(start.url).href);
  return true;
}
