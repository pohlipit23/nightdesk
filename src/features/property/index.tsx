import { useRouteAnnouncer } from "../../app/use-route-announcer";

export default function PropertyPage() {
  useRouteAnnouncer("Hotel");
  return <h1 tabIndex={-1}>Hotel</h1>;
}
