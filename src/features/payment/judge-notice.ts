import type { PaymentMode } from "../../../shared/schemas/stay";

// The notice above the Pay control (R06.8.6, R08.6): what a judge needs to know about this payment mode. Empty for
// `none`: the page then renders nothing and reserves no space for it.
export const JUDGE_NOTICE: string = "";

const NOTICES: Readonly<Record<PaymentMode, string>> = {
  none: JUDGE_NOTICE,
  "test-balance": "Test mode. No card is charged.",
  "stripe-test": "Test mode. Use card 4242 4242 4242 4242, any future date, any three digits.",
};

/** The judge notice for a stay's payment mode. */
export function judgeNoticeFor(mode: PaymentMode): string {
  return NOTICES[mode];
}
