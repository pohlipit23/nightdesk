import { useRef } from "react";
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
  /** True while an accept is on its way; Escape then waits for it. */
  pending?: boolean;
  /** Where focus goes when Escape closes the dialog: the banner's "Accept new price". */
  finalFocus?: () => HTMLElement | null;
  now?: () => number;
}

/**
 * "The price has shifted" (R06.7.1): a parchment notice in the mock's `.d-notice` form over the scrim, with the
 * old total, the new one and the difference, and exactly two answers. Focus starts on "Accept new price".
 */
export function PriceShiftDialog({ change, open, onDismiss, onAccept, onChoose, error, pending = false, finalFocus, now }: PriceShiftDialogProps) {
  const accept = useRef<HTMLButtonElement>(null);
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next, details) => {
        if (next) return;
        // Only Escape closes it; a running accept is allowed to finish first.
        if (details.reason !== "escape-key" || pending) {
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
        <PriceFigures change={change} />
        <PriceActions acceptRef={accept} onAccept={onAccept} onChoose={onChoose} error={error} {...(now ? { now } : {})} />
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default PriceShiftDialog;
