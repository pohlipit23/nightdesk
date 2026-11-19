import { useRouteAnnouncer } from "../../app/use-route-announcer";

export default function PaymentPage() {
  useRouteAnnouncer("Payment");
  return <h1 tabIndex={-1}>Payment</h1>;
}
