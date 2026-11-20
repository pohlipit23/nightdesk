// The Full_Size_Dialog (R05.2.4): the whole photograph at its largest size, ungraded and unmasked, at every
// fright level. The caption is the dialog's title. Escape and Close shut it, and focus goes back to the
// control that opened it: the `opener` the viewer handed over when there is one (a pointer press does not
// focus a button in every browser), else the SDK's default, the element focused before it opened.
import { useState } from "react";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "../../components/dialog";
import { photoCopy } from "./copy";
import type { Photo, PhotoDialogProps } from "./types";
import "./photos.css";

/**
 * Where focus goes on close: the opener while it is still there and usable; else (its photograph failed
 * and was removed, or its slide scrolled away) the page heading, so focus is never dropped on the body.
 */
export function returnTarget(opener: HTMLElement | null): HTMLElement | null {
  if (opener?.isConnected && opener.closest("[inert]") === null) return opener;
  return document.querySelector<HTMLElement>('[data-slot="room-door"] h1') ?? opener;
}

/**
 * The large rendition, then the viewer's rendition if the large one fails, then a neutral box. A missing
 * rendition never leaves a broken image in the dialog, and Close stays where it is.
 */
function FullPhoto({ photo }: { photo: Photo }) {
  const [src, setSrc] = useState<string | null>(photo.fullSrc);
  if (src === null) return <div data-part="full-empty" aria-hidden="true" />;
  return <img src={src} alt={photo.alt} decoding="async" onError={() => setSrc(src !== photo.src ? photo.src : null)} />;
}

export function PhotoDialog({ photo, onClose, opener = null }: PhotoDialogProps & { opener?: HTMLElement | null }) {
  // Keep the last photograph while the dialog plays its closing transition.
  const [last, setLast] = useState<Photo | null>(photo);
  if (photo !== null && photo !== last) setLast(photo);
  const shown = photo ?? last;
  return (
    <Dialog
      open={photo !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogBackdrop />
      <DialogContent data-part="photo-dialog" closeLabel={photoCopy.close} {...(opener ? { finalFocus: () => returnTarget(opener) } : {})}>
        {shown !== null && (
          <>
            <div data-part="full-photo">
              <FullPhoto key={shown.id} photo={shown} />
            </div>
            <DialogTitle data-part="full-caption">{shown.caption ?? shown.alt}</DialogTitle>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default PhotoDialog;
