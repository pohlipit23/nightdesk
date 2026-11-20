// The guest's local calendar date, rechecked once a minute so the Date Picker's min and max follow midnight
// (R04.2.2). The clock and the interval are injected in tests.
import { useEffect, useState } from "react";

export interface TodayClock {
  now: () => number;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
}

/** How often the date is rechecked. */
export const TODAY_RECHECK_MS = 60_000;

const realClock: TodayClock = {
  now: () => Date.now(),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (id) => clearInterval(id as ReturnType<typeof setInterval>),
};

const pad = (n: number) => String(n).padStart(2, "0");

/** The local calendar date of `now` as an ISO date (YYYY-MM-DD). */
export function localTodayIso(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function useToday(clock: TodayClock = realClock): string {
  const [today, setToday] = useState(() => localTodayIso(clock.now()));
  useEffect(() => {
    const check = () => setToday(localTodayIso(clock.now()));
    check();
    const id = clock.setInterval(check, TODAY_RECHECK_MS);
    return () => clock.clearInterval(id);
  }, [clock]);
  return today;
}
