import { useRouteAnnouncer } from "../../app/use-route-announcer";

export default function ResultsPage() {
  useRouteAnnouncer("Results");
  return <h1 tabIndex={-1}>Results</h1>;
}
