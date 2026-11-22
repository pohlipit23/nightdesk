// The hotel's photographs on the House_Tab (amended 2026-11-22, image mosaic): the mosaic first, and under it,
// when there are more photographs than tiles, a disclosure that opens the Photo_Viewer (the carousel with its
// thumbnails, "Full size" and the paging of later image pages) on every photograph. With no photographs the
// Photo_Viewer's neutral placeholder stands, as before (R05.2.6).
import { useId } from "react";
import { Button } from "../../components/button";
import { photoCopy } from "./copy";
import { mosaicLayout } from "./mosaic-layout";
import type { PeekFrame } from "./peek-geometry";
import PhotoMosaic from "./photo-mosaic";
import PhotoViewer from "./photo-viewer";
import type { PhotoViewerProps } from "./types";
import "./photos.css";

export interface HouseGalleryProps extends Omit<PhotoViewerProps, "galleryKey"> {
  /** Whether the Photo_Viewer under the mosaic is open; the page state keeps it (R05.10.3). */
  open: boolean;
  onOpenChange(open: boolean): void;
  /** The openings the mosaic's photographs peek through at full presentation (the look picks them). */
  peek?: PeekFrame;
}

export function HouseGallery({ open, onOpenChange, peek, ...viewer }: HouseGalleryProps) {
  const viewerId = useId();
  const { hidden } = mosaicLayout(viewer.photos.length);
  const viewerProps = { ...viewer, galleryKey: "house" };
  if (viewer.photos.length === 0) return <PhotoViewer {...viewerProps} />;
  // More to browse: a photograph the mosaic does not show, or a later image page. An open viewer stays while it is open.
  const more = hidden > 0 || viewer.hasMore || open;
  return (
    <div data-slot="house-gallery">
      <PhotoMosaic name={viewer.name} photos={viewer.photos} onFailed={viewer.onFailed} onFullSize={viewer.onFullSize} peek={peek} />
      {more && (
        <Button data-part="browse-all" aria-expanded={open} aria-controls={viewerId} onClick={() => onOpenChange(!open)}>
          {photoCopy.browseAll}
        </Button>
      )}
      <div id={viewerId} data-part="viewer" hidden={!open}>
        {open && <PhotoViewer {...viewerProps} />}
      </div>
    </div>
  );
}

export default HouseGallery;
