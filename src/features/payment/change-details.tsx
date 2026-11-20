import { useId, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "../../components/button";
import { hotelUrl } from "../../lib/stay/hotel-url";
import type { StayView } from "../../../shared/schemas/stay";
import { paymentCopy } from "./copy";

const copy = paymentCopy.change;

/**
 * "Change guest details" (R06.8.7): a disclosure in the mock's `.d-clo` form. Details cannot change after the price
 * check, so it says so and offers a fresh start at this hotel; the current hold is left to lapse on its own.
 */
export default function ChangeDetails({ view }: { view: Pick<StayView, "hotel" | "search"> }) {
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
        <Button data-part="restart" onClick={() => navigate(hotelUrl(view))}>
          {copy.restart}
        </Button>
      </div>
    </div>
  );
}
