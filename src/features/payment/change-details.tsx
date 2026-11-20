import { useId, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "../../components/button";
import { hotelUrl } from "../../lib/stay/hotel-url";
import type { StayView } from "../../../shared/schemas/stay";
import { paymentCopy } from "./copy";

const copy = paymentCopy.change;

export interface ChangeDetailsProps {
  view: Pick<StayView, "hotel" | "search">;
  /** While a changed price waits for an answer the restart is held: the price banner is the one way out (R06.7.2). */
  locked?: boolean;
  /** The id of the note that says why, for the held restart's aria-describedby. */
  lockNoteId?: string;
}

/**
 * "Change guest details" (R06.8.7): a disclosure in the mock's `.d-clo` form. Details cannot change after the price
 * check, so it says so and offers a fresh start at this hotel; the current hold is left to lapse on its own.
 */
export default function ChangeDetails({ view, locked = false, lockNoteId }: ChangeDetailsProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const navigate = useNavigate();

  return (
    <div data-part="change">
      <Button data-part="change-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)}>
        {copy.toggle}
      </Button>
      <div id={panelId} data-part="change-panel" hidden={!open}>
        <p>
          {copy.locked} {copy.how}
        </p>
        <Button
          data-part="restart"
          disabled={locked}
          focusableWhenDisabled
          aria-describedby={locked ? lockNoteId : undefined}
          onClick={locked ? undefined : () => navigate(hotelUrl(view))}
        >
          {copy.restart}
        </Button>
      </div>
    </div>
  );
}
