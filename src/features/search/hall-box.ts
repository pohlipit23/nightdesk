// Where the hall stood on screen when a door was opened, kept for the camera walk-in (R07.5.3). The results
// page unmounts the moment the route changes, so the Hall_Stage's frozen copy cannot measure the live hall; it
// takes the box remembered here, so the move starts exactly where the guest saw the hall and ends in the
// same place on the way back (R07.5.5). Memory only, never stored; a reload empties it, and without a box the
// copy fills the window.

export interface HallBox {
  /** Viewport pixels. */
  top: number;
  left: number;
  width: number;
  height: number;
  /** The pointer tilt (-0.5 to 0.5) the hall had, so the first frame of the move matches the last of the hall. */
  tiltX: string;
  tiltY: string;
}

let remembered: HallBox | null = null;

/** Remembers the box of the live hall element, or forgets the last one when there is none to measure. */
export function rememberHallBox(root: Element | null): void {
  if (root === null || typeof root.getBoundingClientRect !== "function") {
    remembered = null;
    return;
  }
  const rect = root.getBoundingClientRect();
  if (!(rect.width > 0) || !(rect.height > 0)) {
    remembered = null;
    return;
  }
  const style = root instanceof HTMLElement ? root.style : null;
  remembered = {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
    tiltX: style?.getPropertyValue("--hall-tilt-x") || "0",
    tiltY: style?.getPropertyValue("--hall-tilt-y") || "0",
  };
}

/** The box remembered at the last open, or null. */
export function peekHallBox(): HallBox | null {
  return remembered;
}

/** For tests. */
export function forgetHallBox(): void {
  remembered = null;
}
