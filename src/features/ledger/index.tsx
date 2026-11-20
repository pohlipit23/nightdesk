import { useParams } from "react-router";
import { StayGate } from "../../components/stay/stay-gate";
import { LedgerPage } from "./ledger-page";

/** `/ledger/:stayId`: the guest ledger inside the stay gate, which routes the stay by its state (R06.3.5). */
export default function LedgerRoute() {
  const { stayId = "" } = useParams();
  return (
    <StayGate key={stayId} stayId={stayId} expect="ledger">
      {(view, _apply, gate) => <LedgerPage view={view} gate={gate} />}
    </StayGate>
  );
}
