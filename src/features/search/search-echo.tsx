// The one slot on the search door that draws a value: the raked echo of a field (R04.1.7, R04.2.6, R04.8.9)
// or the tally of the party (R04.3.5). At Lights On, or when the value cannot be drawn, it renders nothing,
// so RakedText's typeset fallback never shows a value twice beside its own control (R04.1.8, R04.13.1).
// The parent reserves the box (min-block-size = the mark token), so drawing causes no layout shift. A value
// wider than its box is drawn smaller, as the mock's `max-width: 100%` does, never below the smallest mark.
import { useLayoutEffect, useRef, useState } from "react";
import RakedText, { MIN_MARK_HEIGHT } from "../../components/raked-text";
import { CELL_H, drawableText, rakedBox, tallyBox } from "../../components/raked-strokes";
import Tally from "../../components/tally";
import { useFrightView } from "../../theme/fright";

export type SearchEchoProps =
  | { kind: "text"; text: string; height: number; chosen?: boolean }
  | { kind: "tally"; count: number; height: number };

/** The glyph height that keeps a drawing `boxWidth` units wide inside `room` px, at most `ideal`. */
export function fitHeight(ideal: number, boxWidth: number, room: number): number {
  if (!(room > 0) || !(boxWidth > 0)) return ideal;
  const fits = (room * CELL_H) / boxWidth;
  return Math.max(MIN_MARK_HEIGHT, Math.min(ideal, Math.floor(fits)));
}

/** The width of the element's parent, kept current; 0 until measured (and always in jsdom). */
function useRoom<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const parent = ref.current?.parentElement;
    if (!parent) return;
    const measure = () => setRoom(parent.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  return [ref, room] as const;
}

/**
 * The scale that keeps a drawing at the smallest mark inside `room` px, or 1 when it fits. Only a long word
 * on a phone needs it ("BRINDLE BAY" in 374 px); the mock scales its word to fit the same way.
 */
export function fitScale(height: number, boxWidth: number, room: number): number {
  if (!(room > 0) || !(boxWidth > 0)) return 1;
  const width = (boxWidth * height) / CELL_H;
  return width > room ? room / width : 1;
}

function TextEcho({ text, height, chosen }: { text: string; height: number; chosen?: boolean }) {
  const [ref, room] = useRoom<HTMLSpanElement>();
  const box = rakedBox(text).width;
  const h = fitHeight(height, box, room);
  const scale = fitScale(h, box, room);
  return (
    <span ref={ref} data-part="echo" aria-hidden="true" style={scale < 1 ? { scale: String(scale), transformOrigin: "0 50%" } : undefined}>
      <RakedText text={text} height={h} chosen={chosen} />
    </span>
  );
}

function TallyEcho({ count, height }: { count: number; height: number }) {
  const [ref, room] = useRoom<HTMLSpanElement>();
  return (
    <span ref={ref} data-part="echo" aria-hidden="true">
      <Tally count={count} height={fitHeight(height, tallyBox(count).width, room)} />
    </span>
  );
}

export function SearchEcho(props: SearchEchoProps) {
  const { presentation } = useFrightView();
  if (presentation === "plain") return null;
  if (props.kind === "text") {
    const drawable = drawableText(props.text);
    if (drawable === null || drawable.trim() === "") return null;
    return <TextEcho text={props.text} height={props.height} chosen={props.chosen} />;
  }
  if (!Number.isInteger(props.count) || props.count < 1) return null;
  return <TallyEcho count={props.count} height={props.height} />;
}

export default SearchEcho;
