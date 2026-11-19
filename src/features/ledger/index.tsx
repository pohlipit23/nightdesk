import { useRouteAnnouncer } from "../../app/use-route-announcer";

export default function LedgerPage() {
  useRouteAnnouncer("Ledger");
  return <h1 tabIndex={-1}>Ledger</h1>;
}
