import { Link } from "react-router";
import { shellCopy } from "./shell-copy";
import { useRouteAnnouncer } from "./use-route-announcer";
import "./shell.css";

const copy = shellCopy.notFound;

/** An address no route answers: a parchment notice on the wood, as the stay pages' "No such door on this floor". */
export default function NotFound() {
  useRouteAnnouncer(copy.plain);
  return (
    <div data-slot="shell-scene">
      <section data-slot="shell-notice" data-kind="not-found">
        <h1 tabIndex={-1} data-slot="costume-heading">
          <span data-slot="costume-name">{copy.costume}</span> <span data-slot="costume-plain">{copy.plain}</span>
        </h1>
        <p data-part="note">{copy.note}</p>
        <Link to="/" data-part="action">
          {shellCopy.home}
        </Link>
      </section>
    </div>
  );
}
