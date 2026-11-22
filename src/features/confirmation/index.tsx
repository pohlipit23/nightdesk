import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router";
import DeedOfStay from "../../components/deed/deed-of-stay";
import { stayCopy } from "../../components/stay/stay-copy";
import { useFrightView } from "../../theme/fright";
import { deedWords } from "../../../shared/deed";
import type { DeedProps } from "../../../shared/deed";
import { DEMO_CONFIRMATION_PATH, demoDeedOf } from "./demo-state";
import "../../components/stay/stay.css";
import "./confirmation.css";

/**
 * `/confirmation/:stayId`: where the Deed of stay will be shown once a stay is confirmed (R07.10.4). Phase 1 takes no
 * payment and books nothing, so no stay can be confirmed and a real stay id shows only the not-found notice, the same
 * one the stay gate shows. Phase 2 reads the stay here (useStay), maps a `confirmed` stay to the props of
 * `DeedOfStay` (src/components/deed) and renders it.
 *
 * (amended 2026-11-22, owner feedback) The one exception is the demo confirmation: "Skip payment (demo)" on the payment
 * page comes here with a deed built from that stay in the location's state (demo-state.ts). It is shown with a note and
 * a stamp that say it is a demonstration, and nothing here makes a request.
 */
export default function ConfirmationRoute() {
  const location = useLocation();
  // Only the reserved demo address reads a demo deed: a real stay id never shows one, whatever its history entry holds.
  const demo = location.pathname === DEMO_CONFIRMATION_PATH ? demoDeedOf(location.state) : null;
  return demo === null ? <NotConfirmed /> : <DemoConfirmation deed={demo} />;
}

function NotConfirmed() {
  const { presentation } = useFrightView();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${stayCopy.notFound.plain} - Night Desk`;
    heading.current?.focus();
  }, []);
  return (
    <div data-slot="stay-scene" data-presentation={presentation}>
      <section data-slot="stay-notice" data-kind="not-found">
        <h1 ref={heading} tabIndex={-1} data-slot="costume-heading">
          <span data-slot="costume-name">{stayCopy.notFound.costume}</span> <span data-slot="costume-plain">{stayCopy.notFound.plain}</span>
        </h1>
        <Link to="/" data-part="action">
          {stayCopy.notFound.action}
        </Link>
      </section>
    </div>
  );
}

/** The demo confirmation: the note first, then the deed with its stamp, then the way back to a new search. */
function DemoConfirmation({ deed }: { deed: DeedProps }) {
  const { presentation } = useFrightView();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.title = `${deedWords.heading.costume}, ${deedWords.demo.plain.toLowerCase()} - Night Desk`;
    root.current?.querySelector<HTMLElement>('[data-slot="deed"] h1')?.focus();
  }, []);
  return (
    <div data-slot="stay-scene" data-presentation={presentation}>
      <div ref={root} data-slot="confirmation" data-demo="" data-presentation={presentation}>
        <p data-part="demo-note">{deedWords.demo.note}</p>
        <DeedOfStay {...deed} demo />
        {/* Replace this entry, so Back after starting again does not reopen the deed with the guest's name in it. */}
        <Link to="/" replace data-part="again">
          {deedWords.demo.again}
        </Link>
      </div>
    </div>
  );
}
