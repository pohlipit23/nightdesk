import { useId } from "react";
import { Button } from "../../components/button";
import { formatMoney } from "../../../shared/money";
import type { Money } from "../../../shared/money";
import { paymentCopy } from "./copy";

const copy = paymentCopy.pay;

export interface PayButtonProps {
  total: Money;
  /** From the active PaymentProvider. False while the mode is `none`: the control is present but inactive (R06.8.4). */
  available: boolean;
  /** True while a price change waits for the guest's answer (R06.7.2). */
  blocked?: boolean;
  /** True when the last press could not start payment (phase 2). */
  failed?: boolean;
  /** Starts payment. Only ever called when available and not blocked; its Promise is returned from onClick. */
  onPay: () => Promise<unknown>;
}

/**
 * "Pay the ferryman" (R06.8.3, R06.8.4). Visible text is the costume line; the accessible name starts with it and
 * goes on to the plain meaning with the amount (WCAG 2.5.3). `data-agent-confirm` tells the agent bridge what a
 * press would do. While it cannot pay it is `aria-disabled` (still focusable and announced, with the reason linked
 * by `aria-describedby`) and a press does nothing at all.
 */
export default function PayButton({ total, available, blocked = false, failed = false, onPay }: PayButtonProps) {
  const noteId = useId();
  const inactive = !available || blocked;
  // A waiting price change wins over the provider's state.
  // The live control always says that a press accepts the terms (R08.6.2), unless a failure needs saying first.
  let note: string;
  if (blocked) note = copy.blocked;
  else if (!available) note = copy.unavailable;
  else if (failed) note = copy.failed;
  else note = copy.terms;

  return (
    <>
      <Button
        variant="primary"
        data-part="pay"
        aria-label={copy.name(formatMoney(total))}
        aria-describedby={noteId}
        data-agent-confirm={copy.agentConfirm}
        disabled={inactive}
        focusableWhenDisabled
        onClick={inactive ? undefined : () => onPay()}
      >
        {copy.text}
      </Button>
      <p id={noteId} data-part="pay-note" role={note === copy.failed ? "alert" : undefined}>
        {note}
      </p>
    </>
  );
}
