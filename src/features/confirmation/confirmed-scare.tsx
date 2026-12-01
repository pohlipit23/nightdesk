import { useEffect, useRef, useState } from "react";
import type { StayTimers } from "../../lib/stay/use-stay";
import { useSound } from "../../sound/use-sound";
import { nextScareChangeAfter, SCARE_CUES, SCARE_PHASE_AT_MS, scarePhaseAt, type ScarePhase } from "./booking-wait";
import FloorDial from "./lift-dial";

const PANELS = [0, 1, 2, 3, 4, 5];
// The face, in its own 400 by 400 drawing: a long gaunt head, the mouth stretched open in a scream.
const HEAD = "M 200 6 C 96 6 60 96 62 180 C 64 268 104 346 150 386 C 176 404 224 404 250 386 C 296 346 336 268 338 180 C 340 96 304 6 200 6 Z";
const UPPER_TEETH = "M 158 262 Q 200 226 242 262 L 236 270 L 230 256 L 222 276 L 214 254 L 206 280 L 200 254 L 194 280 L 186 254 L 178 276 L 170 256 L 164 270 Z";
const LOWER_TEETH = "M 160 360 Q 200 398 240 360 L 234 352 L 228 368 L 220 346 L 212 372 L 204 344 L 196 372 L 188 344 L 180 370 L 172 348 L 166 364 Z";
const SCARE_FINGERS: ReadonlyArray<{ y: number; w: number }> = [
  { y: 86, w: 46 },
  { y: 110, w: 52 },
  { y: 134, w: 50 },
  { y: 158, w: 40 },
];
// A hand gripping a bar of the gate, fingers wrapped round it towards the guest; the end leaf mirrors it in CSS.
const HAND = (
  <svg data-part="scare-hand" viewBox="0 0 160 300" focusable="false" aria-hidden="true">
    <path data-part="scare-hand-palm" d="M 0 70 q 40 -14 78 6 l 4 120 q -40 22 -82 10 z" />
    <rect data-part="scare-hand-bar" x={70} y={0} width={18} height={300} />
    <path data-part="scare-hand-run" d="M 74 190 q 4 50 -2 100 h 12 q 4 -50 0 -100 z" />
    {SCARE_FINGERS.map(({ y, w }) => (
      <g key={y}>
        <rect data-part="scare-hand-finger" x={58} y={y - 10} width={w} height={20} rx={10} />
        <rect data-part="scare-hand-nail" x={58 + w - 13} y={y - 7} width={10} height={14} rx={4} />
      </g>
    ))}
    <path data-part="scare-hand-blood" d="M 60 80 q 20 -8 36 4 q -10 8 -6 22 q -12 -14 -30 -8 z M 90 140 q 14 6 18 20 q -12 -4 -18 4 z M 64 168 q 6 16 2 30 q -6 -12 -2 -30 z" />
  </svg>
);

export interface ConfirmedScareProps {
  /** Phase timers. The page passes its own scene timers, so tests run the scare by hand. */
  timers: StayTimers;
  /** Called once when the scare is over, by its own clock or by a press. */
  onEnd: () => void;
}

/**
 * The end of the ride (Witching Hour only, once, when this page saw the stay waiting and then confirmed, or the guest
 * pressed Pay this visit): the needle drops to G and the car jolts, the light goes out, a face rushes out of the dark to
 * fill the gate with a scream, hands gripping the bars on both sides, and holds there trembling; then the gate tears open
 * onto the Deed, which is already on the page beneath, focused and announced. At most 2.5 s (amended 2026-12-01, owner).
 *
 * It never holds the booking back: it is hidden from assistive technology, has nothing to focus and lets every pointer
 * through. Any key or pointer press ends it at once; the listeners are passive and never stop the press, so the same
 * press reaches the page. A cue plays only as its phase starts, so a scare ended early plays nothing more.
 */
export default function ConfirmedScare({ timers, onEnd }: ConfirmedScareProps) {
  const [phase, setPhase] = useState<ScarePhase>("jolt");
  const { play } = useSound();
  const playRef = useRef(play);
  const onEndRef = useRef(onEnd);
  // React StrictMode runs the effect twice: a phase's cue is played once whatever happens.
  const played = useRef(new Set<ScarePhase>());
  useEffect(() => {
    playRef.current = play;
    onEndRef.current = onEnd;
  }, [play, onEnd]);
  useEffect(() => {
    let handle: unknown = null;
    let over = false;
    const listen = { capture: true, passive: true } as const;
    const stop = () => {
      over = true;
      if (handle !== null) timers.clear(handle);
      handle = null;
      document.removeEventListener("keydown", end, listen);
      document.removeEventListener("pointerdown", end, listen);
    };
    function end() {
      if (over) return;
      stop();
      onEndRef.current();
    }
    const enter = (p: ScarePhase) => {
      if (over) return;
      setPhase(p);
      const cue = SCARE_CUES[p];
      if (cue !== undefined && !played.current.has(p)) {
        played.current.add(p);
        playRef.current(cue);
      }
      const next = nextScareChangeAfter(SCARE_PHASE_AT_MS[p]);
      if (p === "done" || next === null) {
        end();
        return;
      }
      handle = timers.set(() => {
        handle = null;
        enter(scarePhaseAt(next));
      }, next - SCARE_PHASE_AT_MS[p]);
    };
    document.addEventListener("keydown", end, listen);
    document.addEventListener("pointerdown", end, listen);
    enter("jolt");
    return stop;
  }, [timers]);
  return (
    <div data-part="lift-scare" data-phase={phase} aria-hidden="true">
      <div data-part="scare-stage">
        <div data-part="scare-car">
          <div data-part="lift-walls">
            {PANELS.map((i) => (
              <span key={i} data-part="lift-panel" />
            ))}
          </div>
          <div data-part="lift-dial-mount">
            <FloorDial needle="ground" />
          </div>
        </div>
        <div data-part="scare-dark" />
        <div data-part="scare-face-wrap">
          <svg data-part="scare-face" viewBox="40 0 320 400" focusable="false" aria-hidden="true">
            <defs>
              <radialGradient id="nd-scare-skin" cx="50%" cy="38%" r="62%">
                <stop data-part="face-skin-lit" offset="0" />
                <stop data-part="face-skin-mid" offset="0.55" />
                <stop data-part="face-skin-dark" offset="1" />
              </radialGradient>
              <radialGradient id="nd-scare-glow" cx="50%" cy="50%" r="50%">
                <stop data-part="face-glow-core" offset="0" />
                <stop data-part="face-glow-edge" offset="1" />
              </radialGradient>
              <radialGradient id="nd-scare-throat" cx="50%" cy="45%" r="55%">
                <stop data-part="face-throat-core" offset="0" />
                <stop data-part="face-throat-edge" offset="1" />
              </radialGradient>
            </defs>
            <rect data-part="face-void" x={0} y={0} width={400} height={400} />
            <path data-part="face-skin" fill="url(#nd-scare-skin)" d={HEAD} />
            <path data-part="face-hollow" d="M 92 236 q 30 30 34 76 q -36 -20 -46 -64 z M 308 236 q -30 30 -34 76 q 36 -20 46 -64 z" />
            <path data-part="face-brow" d="M 88 128 q 52 -34 100 6 l -6 18 q -44 -28 -90 -4 z M 312 128 q -52 -34 -100 6 l 6 18 q 44 -28 90 -4 z" />
            <path data-part="face-socket" d="M 96 168 q 8 -34 48 -32 q 40 4 42 34 q -2 36 -44 40 q -42 -2 -46 -42 z" />
            <path data-part="face-socket" d="M 304 168 q -8 -34 -48 -32 q -40 4 -42 34 q 2 36 44 40 q 42 -2 46 -42 z" />
            <circle fill="url(#nd-scare-glow)" cx={142} cy={172} r={34} />
            <circle fill="url(#nd-scare-glow)" cx={258} cy={172} r={34} />
            <circle data-part="face-eye" cx={142} cy={172} r={11} />
            <circle data-part="face-eye" cx={258} cy={172} r={11} />
            <circle data-part="face-pupil" cx={142} cy={173} r={3} />
            <circle data-part="face-pupil" cx={258} cy={173} r={3} />
            <path
              data-part="face-bleed"
              d="M 124 204 q -6 40 2 92 q 8 10 10 -4 q -4 -44 2 -84 z M 150 208 q 2 26 -2 50 q 6 6 8 -4 q 0 -24 0 -44 z M 274 206 q 8 44 -2 104 q -8 10 -10 -4 q 6 -52 0 -94 z M 248 208 q -2 22 2 40 q -6 6 -8 -4 q 0 -20 0 -34 z"
            />
            <path data-part="face-bleed-wet" d="M 128 220 q -2 30 2 64 q 4 -30 2 -64 z M 270 222 q 4 36 -2 76 q -2 -38 0 -76 z" />
            <path data-part="face-socket" d="M 188 206 L 200 248 L 212 206 q -12 -6 -24 0 z" />
            <ellipse data-part="face-lips" cx={200} cy={312} rx={56} ry={80} />
            <ellipse data-part="face-mouth" cx={200} cy={312} rx={50} ry={74} />
            <ellipse fill="url(#nd-scare-throat)" cx={200} cy={322} rx={34} ry={50} />
            <path data-part="face-teeth" d={UPPER_TEETH} />
            <path data-part="face-teeth" d={LOWER_TEETH} />
            <path data-part="face-crack" d="M 236 26 l -16 44 l 16 8 l -22 50 M 220 70 l 24 14 M 82 236 l 28 18 l -8 22 l 24 18 M 326 248 l -26 14 l 6 24 M 160 40 l 8 30 l -12 18" />
            <path
              data-part="face-blood"
              d="M 214 128 q 6 30 -2 60 q 10 -10 10 -60 z M 180 40 q 20 -10 44 6 q -10 18 -6 40 q -10 -24 -38 -46 z M 200 392 q -6 4 -2 8 h 8 q 2 -4 -6 -8 z M 156 368 q -4 20 0 32 h 8 q 0 -14 -8 -32 z"
            />
          </svg>
        </div>
        <div data-part="scare-gate">
          <span data-part="scare-gate-leaf" data-side="start">
            {HAND}
          </span>
          <span data-part="scare-gate-leaf" data-side="end">
            {HAND}
          </span>
        </div>
      </div>
    </div>
  );
}
