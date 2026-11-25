import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrightView } from "../../theme/fright";
import BloodCanvas from "./blood-canvas";
import { BloodInkFilter, useBloodInkId } from "./blood-ink";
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
  /**
   * The hand it is written in: the display face, or the script a name is signed in (amended 2026-11-22, owner
   * feedback). The script is also run through the blood ink filter: a rough soaked edge, pooled strokes and, while wet,
   * the lamp's sheen.
   */
  hand?: "display" | "script";
  /** Horizontal scroll offset (px) of the underlying input so long single-line entries stay aligned with the caret. */
  scrollLeft?: number;
  seed?: number;
}

/** The letters an echo draws: at most `limit` code points (MAX_ECHO_LETTERS unless the caller lifts it). */
export function echoLetters(value: string, limit: number = MAX_ECHO_LETTERS): string[] {
  return [...value.trim()].slice(0, limit);
}

const sameSources = (a: readonly Source[], b: readonly Source[]): boolean =>
  a.length === b.length && a.every((s, i) => s.key === b[i]?.key && s.x === b[i]?.x && s.y === b[i]?.y);

/**
 * The typed text written in blood above its field, with drips from some of the letters (R07.8.2). Decoration only:
 * `aria-hidden`, never a control, and the field under it shows exactly what was typed. At full motion the text is
 * wet and the drips run, and it dries when they settle; at reduced motion it is drawn once in dried blood with no
 * canvas. At Lights On a line has no echo and a signature is plain ink (R07.8.8, R07.10.9). Every character of the
 * value is rendered so long lines never vanish while the control's own glyphs are transparent, and only the first
 * MAX_ECHO_LETTERS letters are measured for drips.
 */
export default function BloodEcho({ value, variant = "line", casing = "upper", hand = "display", scrollLeft = 0, seed = 7 }: BloodEchoProps) {
  const { presentation, motion } = useFrightView();
  const letters = useMemo(() => echoLetters(value, Number.POSITIVE_INFINITY), [value]);
  const text = letters.join("");
  const offset = variant === "line" && scrollLeft > 0 ? scrollLeft : 0;
  const box = useRef<HTMLSpanElement>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [settledText, setSettledText] = useState<string | null>(null);
  const inkId = useBloodInkId("nd-echo-ink");

  // Where each letter stands, so its drip starts at its foot. jsdom has no layout, so there it is all zero. Only the
  // first MAX_ECHO_LETTERS letters can drip, so a long entry or signature costs no more than a short one.
  const measure = useCallback(() => {
    const root = box.current;
    if (root === null) return;
    const marks = root.querySelectorAll<HTMLElement>("[data-ch]");
    const placed = [...marks].slice(0, MAX_ECHO_LETTERS).map((el, i) => ({
      char: letters[i] ?? "",
      x: el.offsetLeft + el.offsetWidth / 2 - offset,
      y: el.offsetTop + el.offsetHeight * 0.92,
    }));
    const next = dripSources(placed, variant === "signature" ? 3 : 5);
    // The same keys at the same places change nothing, so the canvas is not woken for a measure that found no move.
    setSources((prev) => (sameSources(prev, next) ? prev : next));
  }, [letters, variant, offset]);

  // Measured when the text, the motion, the variant, the casing or the hand changes (each changes the letters' widths).
  useLayoutEffect(() => {
    if (motion === "full") measure();
  }, [measure, motion, casing, hand]);

  // The box can change width with no change of value (a window resize, a wider column) and wrap a long signature onto
  // new lines: every letter moves, so measure again, keeping the keys. Only while the drips can run.
  useEffect(() => {
    const root = box.current;
    if (motion !== "full" || root === null || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => measure());
    watch.observe(root);
    return () => watch.disconnect();
  }, [measure, motion]);

  // The display face loads late (font-display: swap) and moves every letter: measure again, keeping the keys.
  useEffect(() => {
    const fonts = typeof document === "undefined" ? undefined : (document.fonts as FontFaceSet | undefined);
    if (motion !== "full" || fonts === undefined) return;
    let live = true;
    const again = () => {
      if (live) measure();
    };
    void fonts.ready.then(again);
    fonts.addEventListener("loadingdone", again);
    return () => {
      live = false;
      fonts.removeEventListener("loadingdone", again);
    };
  }, [measure, motion]);

  if (presentation === "plain") {
    return variant === "signature" ? (
      <span data-slot="blood-echo" data-variant="signature" data-presentation="plain" aria-hidden="true">
        {text}
      </span>
    ) : null;
  }

  const dry = motion === "reduced" || settledText === text;
  const script = hand === "script";
  return (
    <span
      ref={box}
      data-slot="blood-echo"
      data-variant={variant}
      data-casing={casing}
      data-hand={hand}
      data-empty={text === "" ? "" : undefined}
      data-dry={dry ? "" : undefined}
      aria-hidden="true"
    >
      {script ? <BloodInkFilter id={inkId} wet={!dry} /> : null}
      <span data-part="text" style={script ? { filter: `url(#${inkId})` } : undefined}>
        <span data-part="track" style={offset > 0 ? { transform: `translateX(-${offset}px)` } : undefined}>
          {letters.map((char, i) => (
            <span key={i} data-ch={i}>
              {char}
            </span>
          ))}
        </span>
      </span>
      {/* Once dry, a late font or a rewrap that moves the letters draws the dried drips again under where they stand
          now (followLayout). Not while wet: a new letter's drip must run, not be drawn dry. */}
      {motion === "full" && text !== "" ? (
        <BloodCanvas sources={sources} seed={seed} followLayout={dry} onSettled={() => setSettledText(text)} />
      ) : null}
    </span>
  );
}
