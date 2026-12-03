import { useState } from "react";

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
}

function handAngles(at: number, zoneOffsetMinutes: number): { minute: number; hour: number } {
  const local = at + zoneOffsetMinutes * MINUTE;
  const minutes = (((local / MINUTE) % 60) + 60) % 60;
  const hours = (((local / HOUR) % 12) + 12) % 12;
  return { minute: minutes * 6, hour: hours * 30 };
}

/**
 * The brass clock face at Witching Hour: scenery beside the terms, hidden from assistive technology and
 * read-only (amended 2026-12-03, owner). Its hands stand at the last free minute and turn forward, the short
 * way round, when the time it shows moves on.
 */
export default function ClockFace({ at, zoneOffsetMinutes }: ClockFaceProps) {
  const target = handAngles(at, zoneOffsetMinutes);
  // The shown angles accumulate, so a move forward always turns clockwise and a move back anticlockwise.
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
  return (
    <svg data-slot="clock-face" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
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
      <g data-part="hour-hand" style={{ rotate: `${shown.hour}deg` }}>
        <line x1="50" y1="54" x2="50" y2="30" />
      </g>
      <g data-part="minute-hand" style={{ rotate: `${shown.minute}deg` }}>
        <line x1="50" y1="56" x2="50" y2="14" />
        <circle cx="50" cy="14" r="2" />
      </g>
      <circle data-part="boss" cx="50" cy="50" r="3.5" />
    </svg>
  );
}
