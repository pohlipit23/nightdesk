import type { HotelSummary } from "../../../shared/schemas/search";
import { signLines } from "./hotel-text";

export interface BladeSignProps {
  hotel: HotelSummary;
  side: "left" | "right";
  /** The door this sign hangs over: a click on the sign opens or walks to it, as on the leaf. */
  doorIndex?: number;
}

/**
 * The brass blade sign over a door (R04.11.2): the hotel name, "from <total>" and "rated <overall>" when
 * the result has a rating, in plain type. Only fields the result has; never a count it does not contain.
 */
export function BladeSign({ hotel, side, doorIndex }: BladeSignProps) {
  // signLines leaves out empty parts, so the name slot is kept here rather than taken from its first line.
  const lines = signLines(hotel);
  const details = hotel.name === "" ? lines : lines.slice(1);
  return (
    <div data-part="sign" data-side={side} data-door-index={doorIndex}>
      <b data-part="sign-name">{hotel.name}</b>
      {details.map((line) => (
        <span key={line} data-part="sign-line">
          {line}
        </span>
      ))}
    </div>
  );
}

export default BladeSign;
