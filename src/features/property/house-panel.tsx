// The details side of the House_Tab (the mockup's "Nailed to the door" notice): a parchment notice pinned
// to the door with the hotel's descriptions, amenities, policies and what is due at the hotel. Every line is
// the partner's own text, rendered as text (R05.1.3, R05.1.4). When the content failed, the notice says so
// and "Try again" repeats only the content request (R05.1.5).
import { Button } from "../../components/button";
import CostumeHeading from "../../components/costume-heading";
import { dueAtHotelLines } from "../../../shared/price-breakdown";
import { actionsCopy, houseCopy, notices, tabsCopy } from "./copy";
import { DescriptionSections, orderedSections } from "./description-sections";
import type { HousePanelProps } from "./types";
import "./house.css";

const nonEmpty = (lines: readonly string[]) => lines.map((line) => line.trim()).filter((line) => line !== "");

function ListSection({ heading, lines }: { heading: string; lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <section data-part="list">
      <h3 data-part="section-heading">{heading}</h3>
      <ul>
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    </section>
  );
}

export function HousePanel({ content, failed, onRetry }: HousePanelProps) {
  const amenities = nonEmpty(content?.amenities ?? []);
  const policies = nonEmpty(content?.policies ?? []);
  const due = dueAtHotelLines(content);
  // A notice with nothing on it is not nailed up.
  const any = content !== null && (orderedSections(content.descriptions).length > 0 || amenities.length + policies.length + due.length > 0);
  return (
    <div data-slot="house-panel">
      <CostumeHeading costume={tabsCopy.house.name} plain={tabsCopy.house.from} level={2} />
      {failed && (
        <div data-part="notice" data-kind="failed" role="status">
          <p>{notices.contentFailed.plain}</p>
          <Button data-part="retry" onClick={() => onRetry()}>
            {actionsCopy.tryAgain}
          </Button>
        </div>
      )}
      {content !== null && any && (
        <div data-part="notice">
          <DescriptionSections descriptions={content.descriptions} />
          <ListSection heading={houseCopy.amenities} lines={amenities} />
          <ListSection heading={houseCopy.policies} lines={policies} />
          <ListSection heading={houseCopy.dueAtHotel} lines={due} />
        </div>
      )}
    </div>
  );
}

export default HousePanel;
