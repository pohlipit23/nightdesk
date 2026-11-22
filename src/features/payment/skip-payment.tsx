import { useId } from "react";
import { useNavigate } from "react-router";
import { usePageTurn } from "../../components/blood/page-turn";
import { Button } from "../../components/button";
import type { StayView } from "../../../shared/schemas/stay";
import { DEMO_CONFIRMATION_PATH } from "../confirmation/demo-state";
import type { DemoConfirmationState } from "../confirmation/demo-state";
import { paymentCopy } from "./copy";
import { demoDeedFrom } from "./demo-deed";

const copy = paymentCopy.demo;

export interface SkipPaymentProps {
  view: StayView;
}

/**
 * "Skip payment (demo)" (amended 2026-11-22, owner feedback): while card payment is closed, the guest can see the
 * confirmation page this stay would get, as a demonstration. A secondary control under the inactive Pay, with a note
 * that says what it does and that nothing is booked or charged. It makes no request at all: it builds the deed from
 * the stay already on the page and goes to the confirmation route under hands on the glass, as every later step does
 * (a cut at reduced motion and at Lights On).
 */
export default function SkipPayment({ view }: SkipPaymentProps) {
  const noteId = useId();
  const navigate = useNavigate();
  const { turn } = usePageTurn();
  const skip = () => {
    const state: DemoConfirmationState = { demoDeed: demoDeedFrom(view) };
    turn(() => navigate(DEMO_CONFIRMATION_PATH, { state }));
  };
  return (
    <div data-part="demo">
      <Button data-part="skip-demo" aria-label={copy.name} aria-describedby={noteId} onClick={skip}>
        {copy.text}
      </Button>
      <p id={noteId} data-part="demo-note">
        {copy.note}
      </p>
    </div>
  );
}
