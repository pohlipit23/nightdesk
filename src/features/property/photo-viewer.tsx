// The Photo_Viewer (R05.2): the hotel's or a room group's photographs on the Carousel wrapper, a caption
// row under the photograph, "Full size", and a strip of thumbnails. While the Presentation_Flag is `full`
// the photographs show through four gashes in the door; at Lights On they are whole rectangles. That frame
// is the one branch on the flag here (R05.10.4); the grade comes from `--nd-photo-grade`. Nothing is drawn
// into or over a photograph: the raw wood edge sits behind it, and every control and caption sits outside
// its box (R05.2.8).
import { useEffect, useId, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Button } from "../../components/button";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, CarouselViewport } from "../../components/carousel";
import { useFrightView } from "../../theme/fright";
import type { PropertyImage } from "../../../shared/schemas/property";
import { fullSizeOf, photoAlt, photoCopy, photoCount, photosOf, thumbName } from "./copy";
import { clipId } from "./gash-geometry";
import { PhotoGashes } from "./photo-gashes";
import type { Photo, PhotoViewerProps } from "./types";
import "./photos.css";

/** How close to the last loaded photograph the next image page is requested (R05.2.3). */
export const NEAR_END = 3;

const text = (value: string | null | undefined): string | null => (value && value.trim() !== "" ? value.trim() : null);

/**
 * A `PropertyImage` as a Photo: `src` = `md ?? lg ?? sm`, `fullSrc` = `lg ?? src`, `thumbSrc` = `sm ?? src`.
 * Null for an image with no URL at all. `alt` holds the caption or "" (the viewer numbers the rest).
 */
export function photoFromImage(image: PropertyImage): Photo | null {
  const src = text(image.urls.md) ?? text(image.urls.lg) ?? text(image.urls.sm);
  if (src === null) return null;
  const caption = text(image.caption);
  return { id: image.id, src, fullSrc: text(image.urls.lg) ?? src, thumbSrc: text(image.urls.sm) ?? src, alt: caption ?? "", caption };
}

/** A room image URL as a Photo (all three sizes the same, no caption). */
export function photoFromUrl(url: string): Photo {
  return { id: url, src: url, fullSrc: url, thumbSrc: url, alt: "", caption: null };
}

/** The `alt` of the photograph at `index` (from 0): its caption, else "Photo N of <name>" (R05.2.2). */
export function altOf(photo: Photo, index: number, name: string): string {
  return text(photo.caption) ?? photoAlt(index + 1, name);
}

function Arrow({ back }: { back: boolean }) {
  return (
    <svg data-part="arrow" viewBox="0 0 12 18" aria-hidden="true" focusable="false">
      <path d={back ? "M10 1 2 9l8 8" : "M2 1l8 8-8 8"} />
    </svg>
  );
}

/**
 * A thumbnail: the small rendition, then the slide's own rendition if the small one fails, then a neutral
 * hole. A thumbnail that fails never removes a photograph that loads.
 */
function Thumb({ photo }: { photo: Photo }) {
  const [src, setSrc] = useState<string | null>(photo.thumbSrc);
  if (src === null) return <span data-part="thumb-empty" />;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setSrc(src !== photo.src ? photo.src : null)}
    />
  );
}

export function PhotoViewer({ galleryKey, name, photos, page, onPage, hasMore, onNeedMore, onFailed, moreFailed = false, onRetryMore, onFullSize }: PhotoViewerProps) {
  const { presentation } = useFrightView();
  const framed = presentation === "full";
  const rawId = useId();
  const gashId = clipId(rawId, "gash");
  const edgeId = clipId(rawId, "edge");
  const count = photos.length;
  const current = count === 0 ? 0 : Math.min(Math.max(1, page), count);
  const strip = useRef<HTMLDivElement>(null);

  // Keep the photograph the guest was looking at when the list itself changes (an earlier one failed and
  // was removed): reconcile by id only when the ids changed in this gallery and the parent did not pick
  // a new page in the same render. When the shown one itself was removed, settle on its neighbour.
  const root = useRef<HTMLDivElement>(null);
  const memory = useRef<{ ids: string; gallery: string; page: number; id: string | null }>({ ids: "", gallery: galleryKey, page, id: null });
  const ids = photos.map((p) => p.id).join("\n");
  useEffect(() => {
    const m = memory.current;
    const reconcile = m.id !== null && m.gallery === galleryKey && m.ids !== ids && m.page === page;
    if (m.gallery !== galleryKey || count === 0) m.id = null;
    m.ids = ids;
    m.gallery = galleryKey;
    if (count === 0) return;
    if (reconcile) {
      const at = photos.findIndex((p) => p.id === m.id);
      const want = at === -1 ? current : at + 1;
      if (want !== page) {
        onPage(want);
        return;
      }
    }
    m.page = page;
    m.id = photos[current - 1]!.id;
    if (current !== page) onPage(current);
  }, [ids, photos, galleryKey, count, current, page, onPage]);

  // A removed photograph can take the focused thumbnail with it: focus moves to the nearest one left.
  const focusedThumb = useRef<number | null>(null);
  useEffect(() => {
    const at = focusedThumb.current;
    if (at === null || count === 0) return;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    root.current?.querySelectorAll<HTMLButtonElement>('[data-part="thumb"]')[Math.min(at, count - 1)]?.focus();
  }, [ids, count]);
  // The next image page, once per loaded length, when the current photograph is near the end (R05.2.3).
  const askedAt = useRef<number | null>(null);
  useEffect(() => {
    if (!hasMore || count === 0 || count - current > NEAR_END || askedAt.current === count) return;
    askedAt.current = count;
    onNeedMore();
  }, [hasMore, count, current, onNeedMore]);

  // Keep the current thumbnail in view inside the strip; the page itself never scrolls for it.
  useEffect(() => {
    const row = strip.current;
    const button = row?.querySelectorAll("button")[current - 1];
    if (!row || !button || typeof row.scrollTo !== "function") return;
    // The strip is positioned (photos.css), so offsetLeft is measured from its own edge.
    row.scrollTo({ left: button.offsetLeft - (row.clientWidth - button.offsetWidth) / 2 });
  }, [current, count, framed, galleryKey]);

  const frameKind = framed ? "gashes" : "plain";
  const retryNotice =
    moreFailed && onRetryMore ? (
      <div data-part="more-failed">
        <p role="status">{photoCopy.moreFailed}</p>
        <Button data-part="retry" onClick={() => onRetryMore()}>
          {photoCopy.retryMore}
        </Button>
      </div>
    ) : null;
  if (count === 0) {
    return (
      <div data-slot="photo-viewer" data-frame={frameKind} data-gallery={galleryKey}>
        <div data-slot="photo-frame">
          <div data-part="placeholder" aria-hidden="true" />
        </div>
        {retryNotice}
      </div>
    );
  }

  const shown = photos[current - 1]!;
  const caption = text(shown.caption);
  const clip = framed ? ({ "--gash-clip": `url(#${gashId})` } as CSSProperties) : undefined;
  return (
    <div ref={root} data-slot="photo-viewer" data-frame={frameKind} data-gallery={galleryKey}>
      <div
        ref={strip}
        data-part="thumbs"
        role="group"
        aria-label={photoCopy.thumbs}
        onFocus={(event) => {
          const buttons = [...event.currentTarget.querySelectorAll('[data-part="thumb"]')];
          const at = buttons.indexOf(event.target);
          focusedThumb.current = at === -1 ? null : at;
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) focusedThumb.current = null;
        }}
      >
        {photos.map((photo, i) => (
          <button
            key={photo.id}
            type="button"
            data-part="thumb"
            aria-pressed={i + 1 === current}
            aria-label={thumbName(i + 1, text(photo.caption))}
            onClick={() => onPage(i + 1)}
          >
            <Thumb photo={photo} />
          </button>
        ))}
      </div>
      <Carousel aria-label={photosOf(name)} page={current} onPageChange={(next) => onPage(next)}>
        <div data-slot="photo-frame">
          {framed && <PhotoGashes gashId={gashId} edgeId={edgeId} />}
          <CarouselViewport data-part="gashes" style={clip}>
            <CarouselContent>
              {photos.map((photo, i) => {
                const alt = altOf(photo, i, name);
                return (
                  // The SDK makes slides out of view inert and hidden from screen readers.
                  <CarouselItem key={photo.id}>
                    <button
                      type="button"
                      data-part="photo"
                      aria-label={fullSizeOf(alt)}
                      onClick={(event) => onFullSize({ ...photo, alt }, event.currentTarget)}
                    >
                      <img
                        src={photo.src}
                        alt={alt}
                        loading={i === 0 ? "eager" : "lazy"}
                        decoding="async"
                        onError={() => onFailed(photo.id)}
                      />
                    </button>
                  </CarouselItem>
                );
              })}
            </CarouselContent>
          </CarouselViewport>
        </div>
        <div data-part="caption-row">
          <CarouselPrevious aria-label={photoCopy.previous}>
            <Arrow back />
          </CarouselPrevious>
          <div data-part="caption-cell">
            <p data-part="caption">
              <b>{photoCount(current, hasMore ? null : count)}</b>
              {caption !== null && <span>{caption}</span>}
            </p>
            <Button data-part="full-size" onClick={(event) => onFullSize({ ...shown, alt: altOf(shown, current - 1, name) }, event.currentTarget)}>
              {photoCopy.fullSize}
            </Button>
          </div>
          <CarouselNext aria-label={photoCopy.next}>
            <Arrow back={false} />
          </CarouselNext>
        </div>
      </Carousel>
      {retryNotice}
    </div>
  );
}

export default PhotoViewer;
