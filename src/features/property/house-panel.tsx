// The details side of the House_Tab (the mockup's "Nailed to the door" notice): a parchment notice pinned
// to the door with the hotel's descriptions, amenities, policies and what is due at the hotel. Every line is
// the partner's own text, rendered as text (R05.1.3, R05.1.4). When the content failed, the notice says so
// and "Try again" repeats only the content request (R05.1.5).
import { useState } from "react";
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
  // Try again stays in place (and keeps focus) while its request runs, even though the page reports the
  // content as loading again meanwhile.
  const [retrying, setRetrying] = useState(false);
  const showFailed = failed || (retrying && content === null);
  const retry = async (event: { currentTarget: HTMLElement }) => {
    const button = event.currentTarget;
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
      // The details arrived and Try again is gone: the heading keeps the guest's place.
      queueMicrotask(() => {
        if (!button.isConnected && (document.activeElement === null || document.activeElement === document.body)) {
          document.querySelector<HTMLElement>('[data-slot="room-door"] h1')?.focus();
        }
      });
    }
  };
  const amenities = nonEmpty(content?.amenities ?? []);
  const policies = nonEmpty(content?.policies ?? []);
  const due = dueAtHotelLines(content);
  // A notice with nothing on it is not nailed up.
  const any = content !== null && (orderedSections(content.descriptions).length > 0 || amenities.length + policies.length + due.length > 0);
  return (
    <div data-slot="house-panel">
      <CostumeHeading costume={tabsCopy.house.name} plain={tabsCopy.house.from} level={2} />
      {/* The live region is always mounted, so the failure is announced when its text arrives. */}
      <div data-part="failed">
        {/* While a retry runs the text clears, so a second failure is announced again. */}
        <div role="status">{failed && !retrying && <p>{notices.contentFailed.plain}</p>}</div>
        {showFailed && (
          <Button data-part="retry" onClick={retry}>
            {actionsCopy.tryAgain}
          </Button>
        )}
      </div>
      {content !== null && any && (
        // A short scroll box: focusable, so a keyboard guest can read on, and named, so it is not an anonymous stop.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling region must take focus so the keys can scroll it (axe scrollable-region-focusable).
        <div data-part="notice" role="region" aria-label={houseCopy.details} tabIndex={0}>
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
