// The top strip of the room door (the mockup's `.r-top`): "Back to the hall", the hotel name as the page
// `h1`, and one line of facts built only from the fields the content has (R05.1.2). Nothing is added to
// the hotel's own words.
import { Button } from "../../components/button";
import type { PropertyContent } from "../../../shared/schemas/property";
import { checkInFact, checkOutFact, factsLine, headerCopy, ratedByFact, starsFact } from "./copy";
import type { PropertyHeaderProps } from "./types";
import "./house.css";

const numberText = new Intl.NumberFormat("en-GB");
// The score exactly as the partner gave it (no rounding to the formatter's default three places).
const scoreText = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 20, useGrouping: false });

/** "Back to the hall, back to results": the costume words, then the plain meaning (WCAG 2.5.3, coordinator rule). */
export const backName = `${headerCopy.back.text}, ${headerCopy.back.name.charAt(0).toLowerCase()}${headerCopy.back.name.slice(1)}`;

/** The facts the content has, in the mockup's order: stars, address, guest rating, check-in, check-out. */
export function factsOf(content: PropertyContent | null): string {
  if (content === null) return "";
  const facts: string[] = [];
  if (content.stars !== null && Number.isFinite(content.stars) && content.stars > 0) facts.push(starsFact(content.stars));
  if (content.address !== null && content.address.trim() !== "") facts.push(content.address);
  const rating = content.guestRating;
  if (rating !== null && Number.isFinite(rating.overall) && rating.count > 0) {
    facts.push(ratedByFact(scoreText.format(rating.overall), numberText.format(rating.count), rating.count));
  }
  if (content.checkIn !== null && content.checkIn.trim() !== "") facts.push(checkInFact(content.checkIn.trim()));
  if (content.checkOut !== null && content.checkOut.trim() !== "") facts.push(checkOutFact(content.checkOut.trim()));
  return factsLine(facts);
}

export function PropertyHeader({ name, content, onBack }: PropertyHeaderProps) {
  const facts = factsOf(content);
  return (
    <header data-slot="door-top">
      <Button data-part="back" aria-label={backName} onClick={() => onBack()}>
        {headerCopy.back.text}
      </Button>
      <div data-part="title">
        <h1 tabIndex={-1}>{name}</h1>
        {facts !== "" && <p data-part="facts">{facts}</p>}
      </div>
    </header>
  );
}

export default PropertyHeader;
