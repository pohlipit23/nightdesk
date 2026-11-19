import { useRouteAnnouncer } from "../../app/use-route-announcer";

export default function SearchPage() {
  useRouteAnnouncer("Front desk");
  return <h1 tabIndex={-1}>Front desk</h1>;
}
