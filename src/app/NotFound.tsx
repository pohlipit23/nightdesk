import { Link } from "react-router";
import { useRouteAnnouncer } from "./use-route-announcer";

export default function NotFound() {
  useRouteAnnouncer("Page not found");
  return (
    <section>
      <h1 tabIndex={-1}>This corridor leads nowhere</h1>
      <p>
        <Link to="/">Back to the desk</Link>
      </p>
    </section>
  );
}
