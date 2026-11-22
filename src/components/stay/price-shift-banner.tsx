import { useId, type Ref } from "react";
import type { PriceChange } from "../../../shared/schemas/stay";
import { PriceActions, type PriceAcceptError } from "./price-actions";
import { PriceFigures } from "./price-figures";
import { stayCopy } from "./stay-copy";
import "./stay.css";

const copy = stayCopy.price;

export interface PriceShiftBannerProps {
  change: PriceChange;
  onAccept(): Promise<void>;
  onChoose(): void;
  error: PriceAcceptError | null;
  /** Id for the note the page's forward actions point at with aria-describedby. */
  noteId: string;
  /** "Accept new price", where focus goes when Escape closes the dialog. */
  acceptRef?: Ref<HTMLButtonElement>;
  busy?: boolean;
  now?: () => number;
  /** Whole units (the ledger); the payment page leaves it off and keeps exact cents. */
  whole?: boolean;
}

/**
 * What stays on the page while a changed price waits for an answer (R06.7.2): a parchment region named "Price
 * change", sticky at the top of the page body, with the same title, the old and new totals on one line and the
 * same two answers. The dialog opens over it; Escape closes the dialog and leaves this. Its note tells the guest
 * why every forward action on the page is held.
 */
export function PriceShiftBanner({ change, onAccept, onChoose, error, noteId, acceptRef, busy = false, now, whole = false }: PriceShiftBannerProps) {
  const nameId = useId();
  const nowId = useId();
  return (
    <section data-slot="price-shift-banner" aria-labelledby={nameId}>
      <h2 data-part="title">
        <span data-part="costume">{copy.title}</span>{" "}
        <span id={nameId} data-part="plain">
          {copy.region}
        </span>
      </h2>
      <PriceFigures change={change} compact nowId={nowId} whole={whole} />
      <p id={noteId} data-part="lock-note">
        {copy.lockNote}
      </p>
      <PriceActions
        acceptRef={acceptRef}
        onAccept={onAccept}
        onChoose={onChoose}
        error={error}
        busy={busy}
        describedBy={nowId}
        {...(now ? { now } : {})}
      />
    </section>
  );
}

export default PriceShiftBanner;
