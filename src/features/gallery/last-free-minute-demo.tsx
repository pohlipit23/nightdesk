import FeeClock from "../../components/fee-clock/fee-clock";
import { SAMPLE_NOW_MS, SAMPLE_OFFER } from "../../../shared/last-free-minute/sample";
import Section from "./gallery-section";

export const LAST_FREE_MINUTE_ID = "last-free-minute";

/**
 * The judges' sample of the last free minute: the production clock over `nd-offer-1` with the fixed sample
 * clock, so it opens at 8 Dec 2026 17:59 UTC, one "At deadline" press from the stamp, on any real date.
 */
export default function LastFreeMinuteDemo() {
  return (
    <Section title="Sample room rate" id={LAST_FREE_MINUTE_ID}>
      <p data-slot="gallery-caption">Sample terms for an invented room: free to cancel until 8 Dec 2026, 18:00 UTC.</p>
      <FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} headingLevel={3} scrollOnHash={LAST_FREE_MINUTE_ID} />
    </Section>
  );
}
