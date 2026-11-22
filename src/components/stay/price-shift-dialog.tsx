import { useId, useRef } from "react";
import type { PriceChange } from "../../../shared/schemas/stay";
import { AlertDialog, AlertDialogBackdrop, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "../alert-dialog";
import { PriceActions, type PriceAcceptError } from "./price-actions";
import { PriceFigures } from "./price-figures";
import { stayCopy } from "./stay-copy";
import "./stay.css";

const copy = stayCopy.price;

export interface PriceShiftDialogProps {
  change: PriceChange;
  open: boolean;
  /** Escape: the dialog closes and the page shows the banner with the same two answers (R06.7.2). */
  onDismiss(): void;
  onAccept(): Promise<void>;
  onChoose(): void;
  error: PriceAcceptError | null;
  /** True while an accept is on its way; "Choose another room" waits for it. Escape still leaves the banner. */
  pending?: boolean;
  /** Said once when the totals change under an open dialog (a newer price after a 409). */
  announce?: string;
  /** Changes with every announcement, so the same words are said again. */
  announceKey?: number;
  /** Where focus goes when Escape closes the dialog: the banner's "Accept new price". */
  finalFocus?: () => HTMLElement | null;
  now?: () => number;
  /** Whole units (the ledger); the payment page leaves it off and keeps exact cents. */
  whole?: boolean;
}

/**
 * "The price has shifted" (R06.7.1): a parchment notice in the mock's `.d-notice` form over the scrim, with the
 * old total, the new one and the difference, and exactly two answers. Focus starts on "Accept new price".
 */
export function PriceShiftDialog({ change, open, onDismiss, onAccept, onChoose, error, pending = false, announce = "", announceKey = 0, finalFocus, now, whole = false }: PriceShiftDialogProps) {
  const accept = useRef<HTMLButtonElement>(null);
  const nowId = useId();
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next, details) => {
        if (next) return;
        // Only Escape closes it, even while an accept is on its way: the banner then carries the same answers.
        if (details.reason !== "escape-key") {
          details.cancel();
          return;
        }
        onDismiss();
      }}
    >
      <AlertDialogBackdrop data-part="price-scrim" />
      <AlertDialogContent data-part="price-shift" initialFocus={() => accept.current} {...(finalFocus ? { finalFocus } : {})}>
        <AlertDialogTitle data-part="title">{copy.title}</AlertDialogTitle>
        <AlertDialogDescription data-part="subtitle">{copy.subtitle}</AlertDialogDescription>
        <PriceFigures change={change} nowId={nowId} whole={whole} />
        <PriceActions
          acceptRef={accept}
          onAccept={onAccept}
          onChoose={onChoose}
          error={error}
          busy={pending}
          describedBy={nowId}
          {...(now ? { now } : {})}
        />
        <p role="status" className="sr-only">
          <span key={announceKey}>{announce}</span>
        </p>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default PriceShiftDialog;
