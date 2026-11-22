import { useId } from "react";
import type { CSSProperties } from "react";
import { THUMB_BOX, THUMB_PAD, thumbRidges } from "./thumb-ridges";
import type { ThumbRidges } from "./thumb-ridges";

const cache = new Map<number, ThumbRidges>();

/** The ridges for a seed, worked out once per seed for the page's life. */
function ridgesFor(seed: number): ThumbRidges {
  let found = cache.get(seed);
  if (found === undefined) {
    found = thumbRidges(seed);
    cache.set(seed, found);
  }
  return found;
}

export interface ThumbprintProps {
  /** Which copy of the print this is (`data-part`); the caller's CSS keys on it. */
  part: string;
  style?: CSSProperties | undefined;
  /** Which thumb: the same seed draws the same ridges, so a press and the print it leaves match. */
  seed?: number;
}

/**
 * A thumb pad's print (amended 2026-11-22, owner feedback: "an actual thumb press"): the ridges of thumb-ridges.ts,
 * a whorl that flattens into arches towards the joint, worn and forked, inside the pad's outline. The pad's edge fades
 * as a real press does, and the ridges wobble and take the ink unevenly (an SVG filter of turbulence), so it reads as
 * skin on paper and not as an icon. Pure drawing: the colour, the stroke width and any clip belong to the caller's
 * stylesheet. Hidden from assistive technology: a decoration beside the words that say what it does.
 */
export function Thumbprint({ part, style, seed = 1 }: ThumbprintProps) {
  const id = `nd-thumb-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const { ridges, minutiae } = ridgesFor(seed);
  const { cx, cy, rx, ry } = THUMB_PAD;
  return (
    <svg data-part={part} style={style} aria-hidden="true" focusable="false" viewBox={`0 0 ${THUMB_BOX.w} ${THUMB_BOX.h}`}>
      <defs>
        {/* The pad presses hardest in the middle and lightly at its rim: the print fades out there. */}
        <radialGradient id={`${id}-rim`} cx="50%" cy="50%" r="50%">
          <stop offset="0.7" stopColor="currentColor" stopOpacity="1" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
        <mask id={`${id}-pad`} style={{ maskType: "alpha" }} maskUnits="userSpaceOnUse" x="0" y="0" width={THUMB_BOX.w} height={THUMB_BOX.h}>
          {/* No stroke: the caller strokes the ridges on the outer svg, and a stroke inherited here would ring the mask. */}
          <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={`url(#${id}-rim)`} stroke="none" />
        </mask>
        {/* Skin is not a pen: the ridges wobble a little, and the ink takes in patches where the thumb pressed. */}
        <filter id={`${id}-skin`} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={1} seed={seed} result="grain" />
          <feDisplacementMap in="SourceGraphic" in2="grain" scale="1.4" xChannelSelector="R" yChannelSelector="G" result="wobble" />
          <feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves={2} seed={seed + 3} result="blot" />
          <feColorMatrix in="blot" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2.6 0 0 0 -0.5" result="press" />
          <feComposite in="wobble" in2="press" operator="in" />
        </filter>
      </defs>
      <g mask={`url(#${id}-pad)`}>
        <g filter={`url(#${id}-skin)`}>
          {ridges.map((d, i) => (
            <path key={`r${i}`} data-ridge="" d={d} />
          ))}
          {minutiae.map((d, i) => (
            <path key={`m${i}`} data-minutia="" d={d} />
          ))}
        </g>
      </g>
    </svg>
  );
}

export default Thumbprint;
