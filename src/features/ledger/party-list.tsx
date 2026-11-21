import { useId } from "react";
import { ledgerCopy } from "./ledger-copy";
import "./ledger.css";

export interface PartyRoom {
  name: string;
  members: readonly { index: number; heading: string; lead?: boolean }[];
}

/**
 * The party as searched, room by room (R06.4.1, amended 2026-11-21, owner UAT): each guest is a read-only line
 * ("Lead guest", then "With Adult 2", "With Child 1, age 7", R07.8.3); only the lead guest writes anything.
 */
export function PartyList({ rooms }: { rooms: readonly PartyRoom[] }) {
  const headingId = useId();
  return (
    <section data-part="party" aria-labelledby={headingId}>
      <h2 id={headingId} data-part="party-heading">
        {ledgerCopy.party}
      </h2>
      {rooms.map(({ name, members }, r) => (
        <div key={r} data-part="party-room">
          <h3 data-part="room-name">{ledgerCopy.room(r + 1, name)}</h3>
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari and VoiceOver drop list semantics from a list with list-style: none unless the role is explicit. */}
          <ul data-part="members" role="list">
            {members.map(({ index, heading, lead }) => (
              <li key={index}>{lead === true ? heading : ledgerCopy.with(heading)}</li>
            ))}
          </ul>
        </div>
      ))}
      <p data-part="party-note">{ledgerCopy.partyNote}</p>
    </section>
  );
}

export default PartyList;
