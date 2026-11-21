import type { CSSProperties } from "react";
import { useFrightView } from "../../theme/fright";
import "./blood.css";

/** The underline under an accepted line, as long as the entry (R07.8.7). Decoration only; wet while it is drawn at full motion; absent at Lights On. */
export function BloodUnderline({ length, motion }: { length: number; motion: "full" | "reduced" }) {
  // The mono face makes one character one ch, so the stroke underlines what was written.
  const { presentation } = useFrightView();
  if (presentation === "plain") return null;
  const style = { "--blood-length": `${Math.min(Math.max(length, 2), 40)}ch` } as CSSProperties;
  return (
    <svg
      data-slot="blood-underline"
      data-wet={motion === "full" ? "" : undefined}
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 120 6"
      preserveAspectRatio="none"
      style={style}
    >
      <path d="M2 3.4C18 2.4 31 3.7 46 3.2S78 2.2 93 3 111 3.6 118 2.6" />
    </svg>
  );
}

/** A blot beside an error (R07.8.7): ember at its rim, dried blood at its core. The words carry the error, never this. */
export function BloodBlot() {
  const { presentation } = useFrightView();
  if (presentation === "plain") return null;
  return (
    <svg data-slot="blood-blot" aria-hidden="true" focusable="false" viewBox="0 0 16 16">
      <path d="M8.3 1.6c1.4.2 1.7 1.9 2.9 2.4 1.4.6 3.4-.3 3.6 1.3.2 1.4-1.5 2-1.4 3.4.1 1.5 1.9 2.6 1 3.9-.9 1.2-2.6.3-3.9.9-1.2.6-1.6 2.4-3 2.2-1.4-.2-1.5-2-2.7-2.7-1.2-.7-3.1-.1-3.6-1.4-.5-1.4 1.1-2.3 1.1-3.7 0-1.4-1.6-2.5-.9-3.7.8-1.3 2.6-.4 3.9-1 1.3-.7 1.6-1.8 3-1.6Z" />
      <circle cx="14.6" cy="2.4" r="0.9" />
    </svg>
  );
}

/**
 * The night desk's own mark under a countersignature (R07.9.1, R07.10.2): a scrawl and a rule in blood. Decoration
 * only; wet at full motion, dried and still at reduced motion, absent at Lights On.
 */
export function DeskMark({ motion }: { motion: "full" | "reduced" }) {
  const { presentation } = useFrightView();
  if (presentation === "plain") return null;
  return (
    <svg
      data-slot="desk-mark"
      data-wet={motion === "full" ? "" : undefined}
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 120 40"
      preserveAspectRatio="xMinYMid meet"
    >
      <path d="M6 28C14 8 22 8 24 22S34 36 40 18 52 6 58 22s10 12 18-6 18-4 22 6" />
      <path d="M10 34c22-4 60-3 98-8" />
    </svg>
  );
}
