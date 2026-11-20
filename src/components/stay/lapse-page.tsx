import { useEffect, useRef } from "react";
import { Link } from "react-router";
import type { StayView } from "../../../shared/schemas/stay";
import { hotelUrl } from "../../lib/stay/hotel-url";
import { stayCopy } from "./stay-copy";
import "./stay.css";

const copy = stayCopy.lapse;

export type LapseVariant = "expired" | "unavailable" | "hold_failed";

/** Which lapse a stay shows: a failed stay by its reason, anything else (an expired stay, or a hold the clock ended). */
export function lapseVariant(view: Pick<StayView, "state" | "failure">): LapseVariant {
  if (view.state === "failed") return view.failure === "hold_failed" ? "hold_failed" : "unavailable";
  return "expired";
}

const TEXT: Readonly<Record<LapseVariant, { costume: string; plain: string }>> = {
  expired: copy.expired,
  unavailable: copy.unavailable,
  hold_failed: copy.holdFailed,
};

export interface LapsePageProps {
  view: Pick<StayView, "state" | "failure" | "hotel" | "search">;
}

/**
 * The end of a hold (R06.9.1, R06.9.2): a parchment notice on the dark ground with the costume line, its plain
 * meaning and "Search again", which reopens this hotel's page with the same dates, rooms and currency. No guest
 * detail is shown here. Focus goes to the heading when it appears.
 */
export function LapsePage({ view }: LapsePageProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const variant = lapseVariant(view);
  const text = TEXT[variant];
  useEffect(() => {
    heading.current?.focus();
  }, [variant]);
  return (
    <section data-slot="stay-notice" data-kind="lapse" data-variant={variant}>
      <h1 ref={heading} tabIndex={-1} data-slot="costume-heading">
        <span data-slot="costume-name">{text.costume}</span> <span data-slot="costume-plain">{text.plain}</span>
      </h1>
      <p data-part="note">{copy.note}</p>
      <Link to={hotelUrl(view)} data-part="action">
        {copy.action}
      </Link>
    </section>
  );
}

export default LapsePage;
