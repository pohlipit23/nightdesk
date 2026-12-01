import { useId } from "react";
import { ListboxItem } from "../../components/listbox";
import RakedText from "../../components/raked-text";
import { MAX_RAKED_CHARS } from "../../components/raked-strokes";
import { freeWindowEnd } from "../../../shared/cancellation-timeline";
import { formatMoney, majorWholeDigits, WHOLE } from "../../../shared/money";
import { formatPartnerTime } from "../../../shared/partner-time";
import { useFrightView } from "../../theme/fright";
import { blockedReasonText, freeToCancelFob, ratesCopy } from "./copy";
import DoorScenery from "./door-scenery";
import { bedSummary } from "./offer-view";
import type { OfferView, RateOptionProps } from "./types";
import "./rates.css";

/**
 * The fob of a key: its free window, or why it cannot be taken (R05.3.4, R05.3.14). A passed deadline is
 * named from `view.endedDeadline` (`endedDeadlineOf`, worded with the clock the label used), so the reason
 * line never disagrees with the label and a deadline that could not be confirmed is never called ended.
 */
export function fobText(view: OfferView): string {
  if (view.blockedReason !== null) return blockedReasonText(view.blockedReason, null);
  if (view.termsNote === null) {
    const end = freeWindowEnd(view.offer);
    return end === null ? "" : freeToCancelFob(formatPartnerTime(end));
  }
  return blockedReasonText(
    view.termsNote,
    view.termsNote === "deadline_passed" ? view.endedDeadline : null,
    view.unconfirmedWhy ?? undefined,
  );
}

/** From this many drawn digits the total takes the whole first row of a key. */
const LONG_DIGITS = 5;

function KeyIcon() {
  return (
    <svg data-part="key-icon" aria-hidden="true" focusable="false" viewBox="0 0 26 56">
      <circle cx="13" cy="9" r="6" />
      <path d="M13 15v36M13 38h7M13 46h5" />
    </svg>
  );
}

/**
 * One key: one offer as one Listbox option (R05.3.1). At full presentation the first keys of a group rake
 * their whole units beside the currency and the minor part in type; otherwise the total is typeset. This is
 * the one branch on the presentation flag for totals (R05.10.4).
 *
 * The accessible name is the full label of R05.3.2, as visually hidden text (the real text total of
 * R05.3.13 is inside it). The visible parts repeat it in another order and wording, so they are hidden from
 * assistive technology and the name is not an `aria-label`: an `aria-label` that does not contain the
 * visible words fails WCAG 2.5.3 (axe label-content-name-mismatch, serious). The reason a key cannot be
 * taken is its description, so it is still read (R05.3.4).
 */
export default function RateOption({ view, selected, drawn, markHeight }: RateOptionProps) {
  const { presentation } = useFrightView();
  const id = useId();
  const { offer, selectable } = view;
  // Whole units everywhere on the room door (amended 2026-11-22): the typeset total and the raked digits are
  // both the nearest whole unit of the exact total, so the drawing and the text never disagree.
  const total = formatMoney(offer.total, WHOLE);
  // The drawing has no sign, so a negative amount (never expected) is typeset rather than drawn as positive.
  // So is an amount too long to draw, which RakedText would otherwise show as ungrouped digits.
  const digits = majorWholeDigits(offer.total, WHOLE);
  const raked = presentation === "full" && drawn && offer.total.amount >= 0 && digits.length <= MAX_RAKED_CHARS;
  const beds = bedSummary(offer.rooms);
  const fob = fobText(view);
  const describedBy = fob !== "" ? [`${id}-fob`] : [];

  let state: "struck" | "chosen" | "rest" = "rest";
  if (!selectable) state = "struck";
  else if (selected) state = "chosen";

  return (
    <ListboxItem
      value={offer.id}
      label={view.label}
      disabled={!selectable}
      aria-describedby={selectable || describedBy.length === 0 ? undefined : describedBy.join(" ")}
      data-part="key"
      data-drawn={raked ? "true" : "false"}
      data-long={raked && digits.length >= LONG_DIGITS ? "" : undefined}
    >
      <span className="sr-only" data-part="label">
        {view.label}
      </span>
      <span data-part="total" aria-hidden="true">
        {raked ? (
          <>
            <span data-part="currency">{offer.total.currency}</span>
            <span data-part="figure">
              <RakedText text={digits} height={markHeight} chosen={selected} struck={!selectable} />
            </span>
          </>
        ) : (
          <span data-part="total-type" data-state={state}>
            {total}
          </span>
        )}
        <small data-part="state">{selected ? ratesCopy.state.inYourHand : ratesCopy.state.total}</small>
      </span>
      <b data-part="name" aria-hidden="true">
        {view.board ?? view.groupName}
      </b>
      <KeyIcon />
      <span data-part="terms" aria-hidden="true">
        {fob !== "" && (
          <span id={`${id}-fob`} data-part="fob" data-ok={selectable && view.termsNote === null ? "true" : "false"}>
            {fob}
          </span>
        )}
        {beds !== null && <span data-part="beds">{beds}</span>}
      </span>
      {selected && <DoorScenery anchor="selected-key" />}
    </ListboxItem>
  );
}
