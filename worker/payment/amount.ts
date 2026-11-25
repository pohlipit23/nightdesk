// Stay amounts are integers in the currency's minor unit (shared/currency exponents). A card provider's `amount` is the
// same integer for every currency except the two special cases Stripe documents (https://docs.stripe.com/currencies):
// ISK and UGX are zero-decimal currencies that the API still takes as two-decimal values, and a three-decimal currency
// must end in 0. Those are the only places this differs, and they live here.
import { currencyExponent } from "../../shared/currency";
import { PaymentGatewayError } from "./gateway";

const TWO_DECIMAL_FORM_OF_ZERO_DECIMAL = new Set(["ISK", "UGX"]);

/**
 * The provider amount that charges exactly `amount`. A charge is never rounded: an amount the provider would have to
 * round is refused, so the guest is never charged anything but the total they acknowledged.
 */
export function toProviderAmount(amount: number, currency: string): number {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new PaymentGatewayError({ kind: "unsupported_amount" });
  const code = currency.toUpperCase();
  if (TWO_DECIMAL_FORM_OF_ZERO_DECIMAL.has(code)) {
    const scaled = amount * 100;
    if (!Number.isSafeInteger(scaled)) throw new PaymentGatewayError({ kind: "unsupported_amount" });
    return scaled;
  }
  if (currencyExponent(code) === 3 && amount % 10 !== 0) throw new PaymentGatewayError({ kind: "unsupported_amount" });
  return amount;
}

/** The inverse of `toProviderAmount`: a provider amount read back as stay minor units, or undefined when it is not one. */
export function fromProviderAmount(amount: number, currency: string): number | undefined {
  if (!Number.isSafeInteger(amount) || amount < 0) return undefined;
  if (TWO_DECIMAL_FORM_OF_ZERO_DECIMAL.has(currency.toUpperCase())) return amount % 100 === 0 ? amount / 100 : undefined;
  return amount;
}
