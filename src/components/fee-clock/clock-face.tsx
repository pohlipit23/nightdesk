import { useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const TICKS = Array.from({ length: 12 }, (_, i) => i * 30);
const NUMERALS = [
  { label: "XII", x: 50, y: 22 },
  { label: "III", x: 79, y: 53 },
  { label: "VI", x: 50, y: 84 },
  { label: "IX", x: 21, y: 53 },
] as const;

export interface ClockFaceProps {
  at: number;
  zoneOffsetMinutes: number;
  /** The instant the minute hand pointed at when a drag ended; the clock settles it on a snap point. */
  onRelease: (instantMs: number) => void;
}

function handAngles(at: number, zoneOffsetMinutes: number): { minute: number; hour: number } {
  const local = at + zoneOffsetMinutes * MINUTE;
  const minutes = (((local / MINUTE) % 60) + 60) % 60;
  const hours = (((local / HOUR) % 12) + 12) % 12;
  return { minute: minutes * 6, hour: hours * 30 };
}

/** The angle of a point from the centre, clockwise from twelve o'clock, in degrees. */
function pointerAngle(svg: SVGSVGElement, clientX: number, clientY: number): number {
  const box = svg.getBoundingClientRect();
  const dx = clientX - (box.left + box.width / 2);
  const dy = clientY - (box.top + box.height / 2);
  return (Math.atan2(dx, -dy) * 180) / Math.PI;
}

const wrap = (deg: number): number => ((((deg + 180) % 360) + 360) % 360) - 180;

/**
 * The brass clock face at Witching Hour: scenery around the real buttons, hidden from assistive technology.
 * Its minute hand turns forward or back with the preview (a turn the short way round, never a spin), and a
 * mouse or a finger can drag it; one full turn is one hour, and the release settles on a snap point.
 */
export default function ClockFace({ at, zoneOffsetMinutes, onRelease }: ClockFaceProps) {
  const target = handAngles(at, zoneOffsetMinutes);
  // The shown angles accumulate, so a move forward always turns clockwise and a rewind anticlockwise.
  const [shown, setShown] = useState({ at, minute: target.minute, hour: target.hour });
  if (shown.at !== at) {
    const forward = at > shown.at;
    const turn = (from: number, to: number) => {
      let d = (((to - from) % 360) + 360) % 360;
      if (!forward && d !== 0) d -= 360;
      return from + d;
    };
    setShown({ at, minute: turn(shown.minute, target.minute), hour: turn(shown.hour, target.hour) });
  }
  const [drag, setDrag] = useState<{ last: number; turned: number; from: number } | null>(null);
  const minute = shown.minute + (drag?.turned ?? 0);
  const hour = shown.hour + (drag?.turned ?? 0) / 12;

  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDrag({ last: pointerAngle(e.currentTarget, e.clientX, e.clientY), turned: 0, from: at });
  };
  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (drag === null) return;
    const angle = pointerAngle(e.currentTarget, e.clientX, e.clientY);
    setDrag({ ...drag, last: angle, turned: drag.turned + wrap(angle - drag.last) });
  };
  const up = () => {
    if (drag === null) return;
    setDrag(null);
    onRelease(drag.from + (drag.turned / 360) * HOUR);
  };

  return (
    <svg
      data-slot="clock-face"
      data-dragging={drag !== null ? "" : undefined}
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDrag(null)}
    >
      <circle data-part="case" cx="50" cy="50" r="48" />
      <circle data-part="dial" cx="50" cy="50" r="41" />
      {TICKS.map((deg) => (
        <line key={deg} data-part="tick" x1="50" y1="11" x2="50" y2={deg % 90 === 0 ? 17 : 15} transform={`rotate(${deg} 50 50)`} />
      ))}
      {NUMERALS.map((n) => (
        <text key={n.label} data-part="numeral" x={n.x} y={n.y} textAnchor="middle" dominantBaseline="middle">
          {n.label}
        </text>
      ))}
      <g data-part="hour-hand" style={{ rotate: `${hour}deg` }}>
        <line x1="50" y1="54" x2="50" y2="30" />
      </g>
      <g data-part="minute-hand" style={{ rotate: `${minute}deg` }}>
        <line x1="50" y1="56" x2="50" y2="14" />
        <circle cx="50" cy="14" r="2" />
      </g>
      <circle data-part="boss" cx="50" cy="50" r="3.5" />
    </svg>
  );
}
