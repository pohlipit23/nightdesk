import { useId } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useFrightView } from "../../theme/fright";
import { useNarrowViewport } from "./use-narrow-viewport";
import "./blood.css";
import "./blood-script.css";

/** A filter id that is safe in `url(#...)`: useId's colons and the like taken out. */
export function useBloodInkId(prefix = "nd-ink"): string {
  return `${prefix}-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
}

/**
 * The SVG filter that makes text read as written in blood with a finger or a nib (amended 2026-11-22, owner feedback:
 * "the guest name in a written-in-blood script"). The edge is roughed where the blood soaked into the paper, the
 * stroke is thickened and run through the same goo threshold as the canvas (R07.6.3), so thin hairlines pool, and the
 * glyphs are laid back over the pooled ink so no stroke or diacritic is lost to the threshold. Wet, it
 * also takes the specular highlight of the canvas's filter on wide viewports; dry or on narrow mobile GPUs, the sheen
 * is omitted. Hidden from assistive technology; the lighting colour is the defs' `color` (blood.css), so no colour is
 * fixed here.
 */
export function BloodInkFilter({ id, wet }: { id: string; wet: boolean }) {
  const narrow = useNarrowViewport();
  const withShine = wet && !narrow;
  return (
    <svg data-slot="blood-defs" aria-hidden="true" focusable="false" width="0" height="0">
      <filter id={id} colorInterpolationFilters="sRGB" x="-8%" y="-40%" width="116%" height="190%">
        <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves={2} seed={4} result="grain" />
        <feDisplacementMap in="SourceGraphic" in2="grain" scale="1" xChannelSelector="R" yChannelSelector="G" result="rough" />
        <feMorphology in="rough" operator="dilate" radius="0.3" result="fat" />
        <feGaussianBlur in="fat" stdDeviation="0.5" result="soft" />
        <feColorMatrix in="soft" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 10 -3.6" result="goo" />
        {withShine ? (
          <>
            <feGaussianBlur in="goo" stdDeviation="1.4" result="height" />
            <feSpecularLighting in="height" surfaceScale="1.6" specularConstant="0.4" specularExponent="32" lightingColor="currentColor" result="shine">
              <fePointLight x="-40" y="-90" z="160" />
            </feSpecularLighting>
            <feComposite in="shine" in2="goo" operator="in" result="shineOn" />
          </>
        ) : null}
        {/* The glyphs themselves go back over the pooled ink, so the threshold can never take a hairline or a diacritic
            away: the name always reads, and the roughness stays at its edge. The sheen, while wet, stays on top. */}
        <feMerge>
          <feMergeNode in="goo" />
          <feMergeNode in="SourceGraphic" />
          {withShine ? <feMergeNode in="shineOn" /> : null}
        </feMerge>
      </filter>
    </svg>
  );
}

export interface BloodInkProps {
  children: ReactNode;
  /** Fresh blood keeps its sheen; dried blood (the payment page, the deed) has none. */
  wet?: boolean;
}

/**
 * Real text written in blood (amended 2026-11-22, owner feedback): the guest's name on the payment page. Unlike the
 * echo it is the text itself, so it reads, selects and scales as any value does; only the filter is decoration. The
 * caller sets the face and the colour (`--nd-font-script`, `--nd-blood`). At Lights On it is the plain text with no
 * filter, as it is in forced colours (blood-script.css).
 */
export function BloodInk({ children, wet = false }: BloodInkProps) {
  const { presentation } = useFrightView();
  const id = useBloodInkId();
  if (presentation === "plain") return <>{children}</>;
  const style = { filter: `url(#${id})` } as CSSProperties;
  return (
    <span data-slot="blood-ink" data-wet={wet ? "" : undefined}>
      <BloodInkFilter id={id} wet={wet} />
      <span data-part="ink-text" style={style}>
        {children}
      </span>
    </span>
  );
}

export default BloodInk;
