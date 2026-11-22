import { useMemo } from "react";
import type { CSSProperties } from "react";
import { useFrightView } from "../../theme/fright";
import BloodCanvas from "./blood-canvas";
import type { Source } from "./blood-engine";
import { GUEST_THUMB, THUMB_BOX, THUMB_CORE } from "./thumb-ridges";
import { Thumbprint } from "./thumbprint";
import { useForcedColors } from "./use-forced-colors";
import "./blood.css";
import "./thumb-press.css";

/** The print an average thumb leaves when the device reports no contact size (a mouse, a pen), in CSS pixels across. */
export const THUMB_PRESS_SIZE = 62;
const MIN_SIZE = 40;
const MAX_SIZE = 104;
/** A reported contact smaller than this is a point (a mouse or a pen tip), not a pad. */
const PAD_CONTACT = 12;
/** A thumb pad is a little wider than the part of it the screen reports as touching. */
const CONTACT_TO_PRINT = 1.3;

export interface Contact {
  /** Where the thumb went down, in the box the print is drawn in (CSS pixels). */
  x: number;
  y: number;
  /** PointerEvent.width, height and pressure, as the device reports them. */
  width: number;
  height: number;
  pressure: number;
  pointerType: string;
}

/**
 * How big and how deep a press is, from what the device reports (amended 2026-11-22, owner feedback): a touch screen
 * reports the contact's size (PointerEvent.width and height) and sometimes its force (PointerEvent.pressure), and the
 * print follows both. A mouse reports a 1 px contact and a pressure of 0.5 while its button is down, which say nothing
 * about a thumb: it gets an average thumb, pressed evenly. Pure.
 */
export function pressGeometry(contact: Pick<Contact, "width" | "height" | "pressure" | "pointerType">): { size: number; depth: number } {
  const reported = Math.max(contact.width || 0, contact.height || 0);
  const size = reported >= PAD_CONTACT ? Math.min(MAX_SIZE, Math.max(MIN_SIZE, reported * CONTACT_TO_PRINT)) : THUMB_PRESS_SIZE;
  const measured = contact.pointerType !== "mouse" && contact.pressure > 0 && contact.pressure <= 1;
  // A pressure arrives as a 32-bit float (0.8 reads 0.800000011920929): two places are all a print can show.
  return { size: Math.round(size), depth: measured ? Math.round(contact.pressure * 100) / 100 : 0.5 };
}

export type PressPhase = "pressing" | "signed" | "lifted" | "faded";

export interface ThumbPressState {
  /** A fresh number per press: it seeds the turn of the print and keys its drips. */
  id: number;
  x: number;
  y: number;
  size: number;
  /** 0 to 1: how hard the thumb presses. */
  depth: number;
  /** Degrees: a thumb never lands quite straight. */
  turn: number;
  phase: PressPhase;
}

export interface ThumbPressProps {
  press: ThumbPressState;
  /** How long a hold takes to sign, so the blood spreads over exactly that time. */
  holdMs: number;
}

/**
 * A thumb pressed into the sheet (amended 2026-11-22, owner feedback): at the real contact point a thumb pad's print
 * presses in, the size of the contact and as deep as the pressure, and the paper dents and darkens under it. While it
 * is held, blood spreads out from the whorl's core along the ridges, over exactly the hold. Released early, the thumb
 * lifts and takes the print with it. Signed, it lifts and leaves the print behind, smudged where the thumb rolled as it
 * came away, and wet blood runs from its foot (the canvas, at full motion only) and dries. Decoration only: hidden
 * from assistive technology, never takes a press, and still at reduced motion (the phases cut).
 */
export function ThumbPress({ press, holdMs }: ThumbPressProps) {
  const { motion } = useFrightView();
  const { size, phase } = press;
  const height = size * (THUMB_BOX.h / THUMB_BOX.w);
  const style = {
    insetInlineStart: `${press.x}px`,
    insetBlockStart: `${press.y}px`,
    "--press-size": `${size}px`,
    "--press-depth": String(press.depth),
    "--press-turn": `${press.turn}deg`,
    "--press-core-x": `${(THUMB_CORE.x / THUMB_BOX.w) * 100}%`,
    "--press-core-y": `${(THUMB_CORE.y / THUMB_BOX.h) * 100}%`,
  } as CSSProperties;
  const forced = useForcedColors();
  // The blood spreads for the length of the hold, and only while the thumb is down at full motion. The print mounts
  // already pressing; its starting style (thumb-press.css) is where the spread begins.
  const spread = phase === "pressing" && motion === "full" ? ({ transitionDuration: `${holdMs}ms` } as CSSProperties) : undefined;
  // Where the blood runs from: two places low on the pad, in the drip box's own pixels (the box is the print's width
  // and 1.12 times its height, so a drip runs a little way below it and stops short of the word under it).
  const drips = useMemo<Source[]>(
    () => [
      { x: size * 0.43, y: height * 0.86, rate: 3, drops: 2, key: `${press.id}:a` },
      { x: size * 0.62, y: height * 0.9, rate: 2, drops: 1, key: `${press.id}:b` },
    ],
    [size, height, press.id],
  );
  return (
    <span data-slot="thumb-press" data-phase={phase} aria-hidden="true" style={style}>
      <span data-part="dent" />
      <Thumbprint part="press-ridges" seed={GUEST_THUMB} />
      <Thumbprint part="press-blood" seed={GUEST_THUMB} style={spread} />
      <Thumbprint part="press-smudge" seed={GUEST_THUMB} />
      {/* The drips stay through the fade, so they go with the rest of the print and not a frame before it. Forced
          colours hide the whole press (thumb-press.css): no canvas runs under it then. */}
      {(phase === "signed" || phase === "faded") && motion === "full" && !forced ? (
        <span data-part="press-drips">
          <BloodCanvas sources={drips} seed={press.id} config={{ maxBeads: 6, drain: 4000 }} />
        </span>
      ) : null}
    </span>
  );
}

export default ThumbPress;
