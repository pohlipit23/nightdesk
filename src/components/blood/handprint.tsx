// The handprint drawing (R07.7.2, redesigned Alt A): an anatomical handprint with distinct palm muscle pads
// (thenar, hypothenar, metacarpal ridge with hollow central arch), segmented finger phalanges, micro-splatter,
// and tapered downward wet drag smears in 260 by 390 units. No halo shapes around the hand. One leaf with no
// dependencies, shared by the hall's wall scenery and the page turn's stage, so neither imports the other's
// feature. The caller sets the colours and optional organic edge filter: `[data-part="print"]` is the palm and
// fingers, `[data-part="core"]` is the heavier pressure core, and `[data-part="smear"]` is the dragged tracks.
import type { ReactNode } from "react";

export interface HandprintOptions {
  /** Optional SVG filter id (from the caller's defs) for organic fluid edges and wet specular sheen. */
  edgeFilterId?: string;
  /** Optional SVG filter id for ragged downward smear streaks. */
  smearFilterId?: string;
}

export function handprint(options?: HandprintOptions): ReactNode {
  const edgeFilter = options?.edgeFilterId ? `url(#${options.edgeFilterId})` : undefined;
  const smearFilter = options?.smearFilterId ? `url(#${options.smearFilterId})` : undefined;
  return (
    <svg viewBox="0 0 260 390" preserveAspectRatio="xMidYMid meet" focusable="false">
      {/* Tapered downward drag smears from each finger pad and the heel of the palm. */}
      <g data-part="smear" filter={smearFilter}>
        <path d="M74 62C70 150 77 230 74 288l18-12c3-66-2-146 0-212Z" />
        <path d="M114 38c-4 112 5 222 1 297l21-13c2-77-3-182-1-280Z" />
        <path d="M156 54c-3 101 4 191 1 251l18-13c3-64-3-147-1-236Z" />
        <path d="M192 92c-2 78 4 148 1 196l14-10c3-60-1-118 0-184Z" />
        <path d="M88 212c-2 58 8 113 4 163l76-15c4-52 10-95 8-148Z" data-part="smear-heel" />
      </g>

      {/* Main anatomical handprint: hypothenar pad, thenar pad, metacarpal ridge, thumb and segmented fingers. */}
      <g data-part="print" filter={edgeFilter}>
        {/* Outer hypothenar palm pad and heel */}
        <path d="M152 154c26 2 46 18 44 52-2 32-20 62-48 68-20 4-34-6-36-22-2-16 22-18 32-34 9-16 2-40-6-50Z" />
        {/* Thenar muscle pad at thumb base */}
        <path d="M62 184c-8 24 0 62 24 82 16 12 36 10 40-6 2-18-14-36-24-56-8-16-30-34-40-20Z" />
        {/* Upper metacarpal knuckle ridge across base of the four fingers, leaving the centre arch hollow */}
        <path d="M66 154c8-20 32-26 60-26 32 0 62 10 70 28 5 12-6 24-26 22-22-2-34-10-54-8-20 2-34 14-46 6-8-6-8-14-4-22Z" />
        {/* Faint central palm arch bridge */}
        <ellipse data-part="arch" cx="128" cy="202" rx="22" ry="26" />

        {/* Thumb: splayed outward with joint break */}
        <path d="M22 152c-8-10-4-26 8-28 12-2 24 10 28 24 3 10-6 18-16 18-10 0-16-8-20-14Z" />
        <path d="M46 164c8-6 20-2 28 10 6 10-2 22-12 18-10-4-20-20-16-28Z" />

        {/* Index finger: three phalanx pads */}
        <path d="M74 60c-2-16 12-18 18-4 4 10 2 22-6 25-8 2-12-9-12-21Z" />
        <path d="M77 86c1-4 15-4 17 4 2 12 1 22-7 25-8 1-11-15-10-29Z" />
        <path d="M80 119c3-3 16-3 18 5 2 8-4 14-12 14-8 0-8-12-6-19Z" />

        {/* Middle finger: longest, three phalanx pads */}
        <path d="M114 34c0-18 18-18 21-2 2 14-1 26-10 29-9 1-11-13-11-27Z" />
        <path d="M115 66c3-4 19-4 20 6 1 14-1 26-10 29-9 1-11-19-10-35Z" />
        <path d="M116 106c3-4 18-4 20 6 1 10-4 18-12 18-8 0-9-14-8-24Z" />

        {/* Ring finger: three phalanx pads */}
        <path d="M156 50c2-16 18-14 20 0 2 12-2 24-11 26-8 2-10-12-9-26Z" />
        <path d="M155 81c3-4 17-3 19 7 1 12-3 22-11 25-8 1-10-17-8-32Z" />
        <path d="M154 117c3-4 16-3 17 7 1 9-5 16-13 16-6-1-6-14-4-23Z" />

        {/* Pinky finger: shorter and splayed outward */}
        <path d="M196 88c4-14 18-10 18 4 0 12-6 20-14 21-7 1-7-13-4-25Z" />
        <path d="M190 117c4-4 16-1 17 8 1 10-5 19-13 20-8 0-7-17-4-28Z" />
        <path d="M182 146c5-4 16 0 16 8 0 8-8 12-14 10-6-2-5-12-2-18Z" />

        {/* Darker pressure cores inside heel and fingertips */}
        <g data-part="core">
          <ellipse cx="164" cy="236" rx="14" ry="22" transform="rotate(14 164 236)" />
          <ellipse cx="90" cy="232" rx="13" ry="20" transform="rotate(-18 90 232)" />
          <ellipse cx="124" cy="36" rx="5.5" ry="10" />
          <ellipse cx="83" cy="60" rx="5" ry="9" />
          <ellipse cx="166" cy="54" rx="5" ry="9" />
          <ellipse cx="204" cy="94" rx="4.5" ry="8" />
          <ellipse cx="36" cy="144" rx="8" ry="6" transform="rotate(-24 36 144)" />
        </g>

        {/* Micro-splatter droplets near fingertips and heel */}
        <circle cx="106" cy="24" r="2.2" />
        <circle cx="144" cy="28" r="1.8" />
        <circle cx="64" cy="52" r="2.4" />
        <circle cx="184" cy="48" r="1.6" />
        <circle cx="222" cy="84" r="2.1" />
        <circle cx="18" cy="116" r="1.9" />
        <circle cx="152" cy="286" r="2.6" />
      </g>
    </svg>
  );
}
