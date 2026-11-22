import { useId } from "react";
import { ledgerCopy } from "./ledger-copy";
import "./ledger.css";

export interface PartyRoom {
  name: string;
  members: readonly { index: number; heading: string; lead?: boolean }[];
}

/**
 * The rest of the party as searched, as "With" lines on the contract sheet (R06.4.1, amended 2026-11-21, owner UAT;
 * R07.8.3; laid out as entries, amended 2026-11-22): each other guest is a read-only line, "With Adult 2" or
 * "With Child 1, age 7", set in ink because the lead guest wrote nothing for them. The lead guest is the Name entry, so
 * is not listed here. Nothing is shown when the lead guest is the whole party; a room is named only when the party
 * spans more than one.
 */
export function PartyList({ rooms }: { rooms: readonly PartyRoom[] }) {
  const headingId = useId();
  const others = rooms.map((room, r) => ({ ...room, number: r + 1, members: room.members.filter((m) => m.lead !== true) }));
  if (others.every((room) => room.members.length === 0)) return null;
  const named = rooms.length > 1;
  return (
    <section data-part="party" aria-labelledby={headingId}>
      <h2 id={headingId} data-part="party-heading" className="sr-only">
        {ledgerCopy.party}
      </h2>
      {others
        .filter((room) => room.members.length > 0)
        .map(({ name, number, members }) => (
          <div key={number} data-part="party-room">
            {named ? <h3 data-part="room-name">{ledgerCopy.room(number, name)}</h3> : null}
            {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari and VoiceOver drop list semantics from a list with list-style: none unless the role is explicit. */}
            <ul data-part="members" role="list">
              {members.map(({ index, heading }) => (
                <li key={index}>
                  <div data-part="entry" data-entry="with">
                    <span data-part="entry-label">{ledgerCopy.rows.with}</span> <span data-part="entry-value">{heading}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      <p data-part="party-note">{ledgerCopy.partyNote}</p>
    </section>
  );
}

export default PartyList;
