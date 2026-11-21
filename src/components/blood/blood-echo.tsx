import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrightView } from "../../theme/fright";
import BloodCanvas from "./blood-canvas";
import type { Source } from "./blood-engine";
import { dripSources, MAX_ECHO_LETTERS } from "./drip-sources";
import "./blood.css";

export interface BloodEchoProps {
  /** What the guest typed. The echo never alters it, it only draws it. */
  value: string;
  /** `line` is a field's echo; `signature` is a name signed on a deed. */
  variant?: "line" | "signature";
  /** Entries are set in capitals unless they are an address. */
  casing?: "upper" | "none";
  seed?: number;
}

/** The letters an echo draws: at most MAX_ECHO_LETTERS code points. */
export function echoLetters(value: string): string[] {
  return [...value.trim()].slice(0, MAX_ECHO_LETTERS);
}

/**
 * The typed text written in blood above its field, with drips from some of the letters (R07.8.2). Decoration only:
 * `aria-hidden`, never a control, and the field under it shows exactly what was typed. At full motion the text is
 * wet and the drips run, and it dries when they settle; at reduced motion it is drawn once in dried blood with no
 * canvas. At Lights On a line has no echo and a signature is plain ink (R07.8.8, R07.10.9).
 */
export default function BloodEcho({ value, variant = "line", casing = "upper", seed = 7 }: BloodEchoProps) {
  const { presentation, motion } = useFrightView();
  const letters = useMemo(() => echoLetters(value), [value]);
  const text = letters.join("");
  const box = useRef<HTMLSpanElement>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [settledText, setSettledText] = useState<string | null>(null);

  // Where each letter stands, so its drip starts at its foot. jsdom has no layout, so there it is all zero.
  useLayoutEffect(() => {
    const root = box.current;
    if (root === null || motion !== "full") return;
    const marks = root.querySelectorAll<HTMLElement>("[data-ch]");
    const placed = [...marks].map((el, i) => ({
      char: letters[i] ?? "",
      x: el.offsetLeft + el.offsetWidth / 2,
      y: el.offsetTop + el.offsetHeight * 0.92,
    }));
    setSources(dripSources(placed, variant === "signature" ? 3 : 5));
  }, [letters, motion, variant]);

  if (presentation === "plain") {
    return variant === "signature" ? (
      <span data-slot="blood-echo" data-variant="signature" data-presentation="plain" aria-hidden="true">
        {text}
      </span>
    ) : null;
  }

  const dry = motion === "reduced" || settledText === text;
  return (
    <span
      ref={box}
      data-slot="blood-echo"
      data-variant={variant}
      data-casing={casing}
      data-empty={text === "" ? "" : undefined}
      data-dry={dry ? "" : undefined}
      aria-hidden="true"
    >
      <span data-part="text">
        {letters.map((char, i) => (
          <span key={i} data-ch={i}>
            {char}
          </span>
        ))}
      </span>
      {motion === "full" && text !== "" ? <BloodCanvas sources={sources} seed={seed} onSettled={() => setSettledText(text)} /> : null}
    </span>
  );
}
