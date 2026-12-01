export interface TiltBox {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface TiltValue {
  x: string;
  y: string;
}

const clamp = (n: number): string => Math.min(0.5, Math.max(-0.5, n)).toFixed(3);

/**
 * -0.5 to 0.5 across the hall, as the mock; CSS scales by the tilt degrees and --nd-motion-travel.
 * Null when the box has no size (nothing to tilt against).
 */
export function tiltFor(pointer: { x: number; y: number }, box: TiltBox): TiltValue | null {
  if (box.width === 0 || box.height === 0) return null;
  return { x: clamp((pointer.x - box.left) / box.width - 0.5), y: clamp((pointer.y - box.top) / box.height - 0.5) };
}
