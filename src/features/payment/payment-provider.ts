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
