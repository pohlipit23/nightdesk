import { useState } from "react";
import { Button } from "../../components/button";
import FeeClock from "../../components/fee-clock/fee-clock";
import { SAMPLE_NOW_MS, SAMPLE_OFFER } from "../../../shared/last-free-minute/sample";
import Section from "./gallery-section";

export const LAST_FREE_MINUTE_ID = "last-free-minute";

export const sampleTakeKey = "Take this key (sample)";
export const sampleTaken = "A sample. Nothing was booked.";

/**
 * The judges' sample of the last free minute: the production clock over `nd-offer-1` with the fixed sample
 * clock, so it stands at 8 Dec 2026 17:59 UTC on any real date. Its own "Take this key" plays what the room
 * door's press plays (amended 2026-12-03, owner) and books nothing.
 */
export default function LastFreeMinuteDemo() {
  const [accepted, setAccepted] = useState(0);
  return (
    <Section title="Sample room rate" id={LAST_FREE_MINUTE_ID}>
      <p data-slot="gallery-caption">Sample terms for an invented room: free to cancel until 8 Dec 2026, 18:00 UTC.</p>
      <FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} headingLevel={3} accepted={accepted} scrollOnHash={LAST_FREE_MINUTE_ID} />
      <Button variant="primary" data-part="sample-take" onClick={() => setAccepted((n) => n + 1)}>
        {sampleTakeKey}
      </Button>
      <p data-slot="gallery-caption" role="status">
        {accepted > 0 ? sampleTaken : ""}
      </p>
    </Section>
  );
}
