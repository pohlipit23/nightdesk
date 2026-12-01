// A press of Pay for a stay in this browser visit (spec lift-scare, amended 2026-12-01, owner). The confirmation page
// reads it once, so a guest who pressed Pay rides the lift to its end even when the booking was confirmed before the
// page's first read. It lives in sessionStorage: it belongs to this tab, survives the round trip to the hosted payment
// page, and is never put in a URL. Only the stay id is kept. A browser that refuses storage simply records nothing.
const keyOf = (stayId: string) => `nd-pay-press:${stayId}`;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function recordPayPress(stayId: string): void {
  try {
    storage()?.setItem(keyOf(stayId), "1");
  } catch {
    // Storage full or refused: no ride is recorded, nothing else changes.
  }
}

export function payPressedThisVisit(stayId: string): boolean {
  try {
    return storage()?.getItem(keyOf(stayId)) === "1";
  } catch {
    return false;
  }
}

export function forgetPayPress(stayId: string): void {
  try {
    storage()?.removeItem(keyOf(stayId));
  } catch {
    // Nothing to forget.
  }
}
