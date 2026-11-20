// The four gashes of the room door (the mockup's `#nd-gash` and `#nd-gash2` clip paths), as path data in
// objectBoundingBox units (0 to 1 across the photo frame). Shape data, like the stroke geometry in
// raked-strokes.ts, not a token category. The edge paths are a little wider than the gashes, so the raw
// wood shows as a broken rim round each one, behind the photograph.

/** The gashes the photograph shows through (`#nd-gash`). */
export const GASH_PATHS: readonly string[] = [
  "M.245 .03Q.28 .5 .075 .97Q.04 .5 .245 .03Z",
  "M.47 .05Q.505 .495 .3 .94Q.265 .495 .47 .05Z",
  "M.695 .07Q.73 .49 .525 .91Q.49 .49 .695 .07Z",
  "M.92 .09Q.955 .485 .75 .88Q.715 .485 .92 .09Z",
];

/** The raw wood round each gash (`#nd-gash2`), wider than the gash it frames. */
export const EDGE_PATHS: readonly string[] = [
  "M.25 .015Q.3 .5 .07 .985Q.02 .5 .25 .015Z",
  "M.475 .035Q.525 .495 .295 .955Q.245 .495 .475 .035Z",
  "M.7 .055Q.75 .49 .52 .925Q.47 .49 .7 .055Z",
  "M.925 .075Q.975 .485 .745 .895Q.695 .485 .925 .075Z",
];

/** `useId()` gives ids with colons; a `url(#id)` reference needs them escaped or replaced. */
export function clipId(raw: string, part: "gash" | "edge"): string {
  return `nd-${part}-${raw.replace(/[^A-Za-z0-9_-]/g, "")}`;
}
