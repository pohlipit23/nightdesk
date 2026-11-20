// The one polite live region of the results page (R04.5.6). ResultsPage renders `message` in a
// `role="status"` element; `announce` sets it. The same text twice clears the region first, so a screen
// reader hears the repeat.
import { useCallback, useEffect, useRef, useState } from "react";

/** How long the region stays empty before a repeated text is set again. */
export const REPEAT_GAP_MS = 60;

export interface LiveRegion {
  message: string;
  announce(text: string): void;
}

export function useLiveRegion(gapMs: number = REPEAT_GAP_MS): LiveRegion {
  const [message, setMessage] = useState("");
  const current = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      if (timer.current !== undefined) clearTimeout(timer.current);
    },
    [],
  );

  const announce = useCallback(
    (text: string) => {
      if (timer.current !== undefined) {
        clearTimeout(timer.current);
        timer.current = undefined;
      }
      if (text === "") return;
      if (current.current === text) {
        current.current = "";
        setMessage("");
        timer.current = setTimeout(() => {
          timer.current = undefined;
          current.current = text;
          setMessage(text);
        }, gapMs);
        return;
      }
      current.current = text;
      setMessage(text);
    },
    [gapMs],
  );

  return { message, announce };
}
