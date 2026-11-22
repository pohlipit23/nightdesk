// The image mosaic (amended 2026-11-22, image mosaic): the hotel's own photographs as one large tile and up to
// six small ones, in an asymmetric grid, in place of the carousel as the House_Tab's first view. Every tile is
// a Button that opens the Full_Size_Dialog at its photograph; the tiles' sizes come from the grid and its
// aspect ratios (photos.css), never from the images, so nothing moves while they load.
//
// While the Presentation_Flag is `full` each photograph peeks through an opening in the surface the look lays
// over it (amended 2026-11-22, hotel overview: the room door's scratched, peeking-through treatment brought back):
// the large one behind claw gashes, the small ones through torn holes, or rips in wallpaper, or rakes through a
// sheet (peek-geometry.ts). The opening is a clip of the photograph, never anything drawn over it, and its rim is
// a drop shadow of the clipped photograph (photos.css). At Lights On the tiles are whole, ungraded rectangles.
// That frame is the one branch on the flag here, as in the Photo_Viewer (R05.10.1).
import { useId } from "react";
import { useFrightView } from "../../theme/fright";
import { fullSizeOf, mosaicOf } from "./copy";
import { mosaicLayout } from "./mosaic-layout";
import { peekId, peekShapeOf } from "./peek-geometry";
import type { PeekFrame } from "./peek-geometry";
import { altOf } from "./photo-viewer";
import type { Photo } from "./types";
import "./photos.css";

export interface PhotoMosaicProps {
  /** The hotel's name, for the group's name and each photograph's `alt` ("Photo N of <name>", R05.2.2). */
  name: string;
  /** Every photograph loaded so far, in gallery order; the mosaic shows the first seven. */
  photos: Photo[];
  /** A photograph failed to load: the page removes it and the mosaic closes up (R05.2.9). */
  onFailed(id: string): void;
  /** `opener` gets focus back when the dialog closes. */
  onFullSize(photo: Photo, opener: HTMLElement): void;
  /** The openings the photographs peek through at full presentation; the look picks them. */
  peek?: PeekFrame;
}

// Size hints for the image elements. The tile's box is the grid's, so these only say which shape the image
// is expected to be (4:3, the shape of every tile at the largest widths); the browser reserves no space from them
// that the grid has not already reserved.
const HERO_SIZE = { width: 800, height: 600 } as const;
const TILE_SIZE = { width: 400, height: 300 } as const;

export function PhotoMosaic({ name, photos, onFailed, onFullSize, peek = "gashes" }: PhotoMosaicProps) {
  const { presentation } = useFrightView();
  const rawId = useId();
  const { shown, slots } = mosaicLayout(photos.length);
  if (shown === 0) return null;
  const peeking = presentation === "full";
  return (
    <div data-slot="photo-mosaic" data-frame={peeking ? peek : "plain"} data-count={shown} role="group" aria-label={mosaicOf(name)}>
      {peeking && (
        <svg data-part="peek-defs" width="0" height="0" aria-hidden="true" focusable="false">
          <defs>
            {slots.map((slot) => (
              <clipPath key={slot.index} id={peekId(rawId, slot.index)} clipPathUnits="objectBoundingBox">
                {peekShapeOf(peek, slot.index).map((d) => (
                  <path key={d} d={d} />
                ))}
              </clipPath>
            ))}
          </defs>
        </svg>
      )}
      {slots.map((slot) => {
        const photo = photos[slot.index]!;
        const alt = altOf(photo, slot.index, name);
        const size = slot.hero ? HERO_SIZE : TILE_SIZE;
        return (
          <button
            key={photo.id}
            type="button"
            data-part="tile"
            data-area={slot.area}
            data-hero={slot.hero ? "true" : undefined}
            aria-label={fullSizeOf(alt)}
            onClick={(event) => onFullSize({ ...photo, alt }, event.currentTarget)}
          >
            {/* The rim of the opening is this wrapper's drop shadow of the clipped photograph inside it. */}
            <span data-part="peek">
              <img
                src={photo.src}
                alt={alt}
                width={size.width}
                height={size.height}
                loading={slot.hero ? "eager" : "lazy"}
                fetchPriority={slot.hero ? "high" : "auto"}
                decoding="async"
                style={peeking ? { clipPath: `url(#${peekId(rawId, slot.index)})` } : undefined}
                onError={() => onFailed(photo.id)}
              />
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default PhotoMosaic;
