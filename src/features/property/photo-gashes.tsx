// The gashes in the door: the clip paths the photo viewport shows through, and the raw wood round them,
// which sits behind the photograph (R05.2.8). Rendered only when the photographs are framed by the door;
// it holds no state. The ids come from the viewer's useId(), so two viewers never share a clip.
import { EDGE_PATHS, GASH_PATHS } from "./gash-geometry";

export interface PhotoGashesProps {
  gashId: string;
  edgeId: string;
}

export function PhotoGashes({ gashId, edgeId }: PhotoGashesProps) {
  return (
    <>
      <span data-part="edge" aria-hidden="true" style={{ clipPath: `url(#${edgeId})` }} />
      <svg data-part="gash-defs" width="0" height="0" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id={gashId} clipPathUnits="objectBoundingBox">
            {GASH_PATHS.map((d) => (
              <path key={d} d={d} />
            ))}
          </clipPath>
          <clipPath id={edgeId} clipPathUnits="objectBoundingBox">
            {EDGE_PATHS.map((d) => (
              <path key={d} d={d} />
            ))}
          </clipPath>
        </defs>
      </svg>
    </>
  );
}

export default PhotoGashes;
