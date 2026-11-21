// One moon behind a calendar day (R07.3.4, R07.3.5): decoration, `aria-hidden`, drawn from the day's place in
// the stay. A free day is a full moon; the first night of the stay a waxing crescent and the last a waning one;
// the days between are dark. Colours and the darkening are in board.css, read from the day's `data-*` state.

export type MoonPhase = "full" | "waxing" | "waning" | "dark";

export interface MoonProps {
  phase: MoonPhase;
}

/**
 * The phase of a day from the calendar's own state: its place in the range. While the guest is choosing check-out
 * the calendar reports the chosen check-in as both ends of a one-day range (a real stay is at least two days
 * long); that day is the first night, so it is a waxing crescent and stays marked wherever focus goes.
 */
export function phaseOf(day: { inRange: boolean; rangeStart: boolean; rangeEnd: boolean }): MoonPhase {
  if (day.rangeStart) return "waxing";
  if (day.rangeEnd) return "waning";
  return day.inRange ? "dark" : "full";
}

// The crescents are the right (waxing) or left (waning) rim of the disc: an outer half circle and an inner
// ellipse arc back to the top.
const WAXING = "M12 1 A11 11 0 0 1 12 23 A7 11 0 0 0 12 1 Z";
const WANING = "M12 1 A11 11 0 0 0 12 23 A7 11 0 0 1 12 1 Z";

export function Moon({ phase }: MoonProps) {
  return (
    <svg data-part="moon" data-phase={phase} viewBox="0 0 24 24" focusable="false" aria-hidden="true">
      <circle data-part="disc" cx="12" cy="12" r="11" />
      {phase === "waxing" && <path data-part="crescent" d={WAXING} />}
      {phase === "waning" && <path data-part="crescent" d={WANING} />}
    </svg>
  );
}

export default Moon;
