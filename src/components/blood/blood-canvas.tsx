import { useId, useRef } from "react";
import type { CSSProperties } from "react";
import { useFrightView } from "../../theme/fright";
import { useBlood } from "./use-blood";
import type { UseBloodOptions } from "./use-blood";
import { useNarrowViewport } from "./use-narrow-viewport";
import "./blood.css";

export interface BloodCanvasProps extends UseBloodOptions {
  className?: string;
  /** The specular highlight is the costly part of the filter; omitted by default on narrow viewports (< 48rem). */
  shine?: boolean;
}

/**
 * One canvas and one SVG filter (goo and specular, R07.6.3). Hidden from assistive technology, never takes a press,
 * below content, and absent at Lights On. The colours are the `--nd-blood*` tokens, read through computed style.
 */
export default function BloodCanvas({ className, shine, ...options }: BloodCanvasProps) {
  const { presentation } = useFrightView();
  const narrow = useNarrowViewport();
  const withShine = shine ?? !narrow;
  const canvas = useRef<HTMLCanvasElement>(null);
  const filterId = `nd-blood-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  useBlood(canvas, options);
  if (presentation === "plain") return null;
  const style = { filter: `url(#${filterId})` } as CSSProperties;
  return (
    <>
      <svg data-slot="blood-defs" aria-hidden="true" focusable="false" width="0" height="0">
        <filter id={filterId} colorInterpolationFilters="sRGB" x="-5%" y="-5%" width="110%" height="110%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.6" result="soft" />
          <feColorMatrix in="soft" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 16 -6" result="goo" />
          {withShine ? (
            <>
              <feGaussianBlur in="goo" stdDeviation="1.2" result="height" />
              <feSpecularLighting in="height" surfaceScale="3" specularConstant="0.7" specularExponent="18" lightingColor="currentColor" result="shine">
                <fePointLight x="-30" y="-60" z="90" />
              </feSpecularLighting>
              <feComposite in="shine" in2="goo" operator="in" result="shineOn" />
              <feMerge>
                <feMergeNode in="goo" />
                <feMergeNode in="shineOn" />
              </feMerge>
            </>
          ) : null}
        </filter>
      </svg>
      <canvas ref={canvas} data-slot="blood-canvas" className={className} aria-hidden="true" style={style} />
    </>
  );
}
