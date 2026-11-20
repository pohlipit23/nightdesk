// The Full_Size_Dialog (R05.2.4): the whole photograph at its largest size, ungraded and unmasked, at every
// fright level. The caption is the dialog's title. Escape and Close shut it; the SDK returns focus to the
// control that opened it.
import { useState } from "react";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "../../components/dialog";
import { photoCopy } from "./copy";
import type { Photo, PhotoDialogProps } from "./types";
import "./photos.css";

export function PhotoDialog({ photo, onClose }: PhotoDialogProps) {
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
      <DialogContent data-part="photo-dialog" closeLabel={photoCopy.close}>
        {shown !== null && (
          <>
            <div data-part="full-photo">
              <img src={shown.fullSrc} alt={shown.alt} decoding="async" />
            </div>
            <DialogTitle data-part="full-caption">{shown.caption ?? shown.alt}</DialogTitle>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default PhotoDialog;
