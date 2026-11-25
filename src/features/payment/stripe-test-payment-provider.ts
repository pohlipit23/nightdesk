import { beginPayment as beginPaymentApi, type PaymentStarted } from "../../lib/api/stays";
import { stayConfirmationPath } from "../../lib/stay/route-for-state";
import type { PaymentProvider } from "./payment-provider";

/**
 * Stripe test mode (spec 08, R08.5, R08.6.4): pressing Pay posts the acceptance of the terms; the Worker opens a hosted
 * Checkout Session for the acknowledged total and answers with its address, which the page follows as a top-level
 * navigation (`followPaymentStart` allows only the one checkout origin). The card is entered on that page, never here.
 * A stay that is already past the press answers with no address, and is read on its confirmation page instead.
 */
export function createStripeTestPaymentProvider(begin: (stayId: string) => Promise<PaymentStarted> = beginPaymentApi): PaymentProvider {
  return {
    id: "stripe-test",
    isAvailable: () => true,
    async begin(stay) {
      const { view, redirect } = await begin(stay.stayId);
      if (redirect !== null) return { kind: "redirect", url: redirect.url };
      return { kind: "route", path: stayConfirmationPath(view.stayId) };
    },
  };
}

export const stripeTestPaymentProvider = createStripeTestPaymentProvider();
