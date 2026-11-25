import type { StayView } from "../../../shared/schemas/stay";
import { startPayment as startPaymentApi } from "../../lib/api/stays";
import { stayConfirmationPath } from "../../lib/stay/route-for-state";
import type { PaymentProvider } from "./payment-provider";

/**
 * Test balance (spec 08, R08.6.1): no card. Pressing Pay posts the acceptance of the terms; the Worker books at once
 * from the partner's staging balance and the stay moves on to `booking`. The start is an in-app move to the stay's
 * confirmation page, which shows the wait and the outcome.
 */
export function createTestBalancePaymentProvider(startPayment: (stayId: string) => Promise<StayView> = startPaymentApi): PaymentProvider {
  return {
    id: "test-balance",
    isAvailable: () => true,
    async begin(stay) {
      const next = await startPayment(stay.stayId);
      return { kind: "route", path: stayConfirmationPath(next.stayId) };
    },
  };
}

export const testBalancePaymentProvider = createTestBalancePaymentProvider();
