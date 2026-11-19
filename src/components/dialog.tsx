import { DialogClose, DialogContent as SdkDialogContent } from "@ui-sdk/react/dialog";
import type { ComponentProps } from "react";
import "./surfaces.css";

export { Dialog, DialogBackdrop, DialogClose, DialogDescription, DialogTitle, DialogTrigger } from "@ui-sdk/react/dialog";

export type DialogContentProps = ComponentProps<typeof SdkDialogContent> & { closeLabel?: string };

// A dialog always has a way out, so the close control is part of the content.
export function DialogContent({ children, closeLabel = "Close", ...props }: DialogContentProps) {
  const close = <DialogClose>{closeLabel}</DialogClose>;
  return (
    <SdkDialogContent {...props}>
      {typeof children === "function"
        ? (state) => (
            <>
              {children(state)}
              {close}
            </>
          )
        : (
            <>
              {children}
              {close}
            </>
          )}
    </SdkDialogContent>
  );
}
