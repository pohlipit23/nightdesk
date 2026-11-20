import type { PaymentProvider } from "./payment-provider";

/** Phase 1: no payment provider. Never available, and asking it to begin starts nothing. */
export const noopPaymentProvider: PaymentProvider = {
  id: "noop",
  isAvailable: () => false,
  begin: async () => ({ kind: "unavailable" }),
};
