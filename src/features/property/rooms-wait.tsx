// The wait in the rooms' place on the house overview while the offers load (R05.3.9 "Checking the rooms" in
// type in place of the rooms, no skeleton Key; amended 2026-11-22, hotel overview). It speaks the hall's
// language for a wait (spec ui-redesign R07.4, the light under the doors): a shut door with lamplight in the
// gap under it, and now and then the shadow of feet passing behind it, slowly. Nothing flashes and nothing
// stands for a room, a key or a count the data does not hold. The status line is the honest one: what is
// being checked, and for which nights and party.
//
// The scene is decoration (aria-hidden, never focusable) and is drawn only at full presentation; the feet only
// with full motion. At Lights On the wait is its two lines of type. The words are announced by the door's
// polite live region ("Checking the rooms"; it mounts empty and takes the words a commit later, late-status.tsx,
// so a first load announces them too), so the status line here is hidden from assistive technology and the
// line under it is read in place.
import { useFrightView } from "../../theme/fright";
import { roomsWaitCopy, roomsWaitFor } from "./copy";

export interface RoomsWaitProps {
  /**
   * Nights and guests of the search on its way (the one the guest just asked Check rates for, else the one in
   * force); 0 when nothing names them.
   */
  nights: number;
  guests: number;
}

export function RoomsWait({ nights, guests }: RoomsWaitProps) {
  const { presentation, motion } = useFrightView();
  const line = nights > 0 && guests > 0 ? roomsWaitFor(nights, guests) : roomsWaitCopy.plain;
  return (
    <div data-slot="rooms-wait" data-presentation={presentation}>
      {presentation === "full" && (
        <div data-part="scene" aria-hidden="true">
          <i data-part="panel" />
          <i data-part="glow" />
          <i data-part="spill" />
          <i data-part="strip" />
          {motion === "full" && (
            <span data-part="walker">
              <i data-part="foot" data-foot="left" />
              <i data-part="foot" data-foot="right" />
            </span>
          )}
          <i data-part="rule" data-n="1" />
          <i data-part="rule" data-n="2" />
          <i data-part="rule" data-n="3" />
        </div>
      )}
      <p data-part="status" aria-hidden="true">
        {roomsWaitCopy.status}
      </p>
      <p data-part="for">{line}</p>
    </div>
  );
}

export default RoomsWait;
