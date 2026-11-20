import { DialogClose, DialogContent as SdkDialogContent } from "@ui-sdk/react/dialog";
import type { ComponentProps } from "react";
import "./surfaces.css";

export { Dialog, DialogBackdrop, DialogClose, DialogDescription, DialogTitle, DialogTrigger } from "@ui-sdk/react/dialog";

export type DialogContentProps = ComponentProps<typeof SdkDialogContent> & { closeLabel?: string; withoutClose?: boolean };

// The close control is part of the content unless the caller supplies its own and sets withoutClose.
export function DialogContent({ children, closeLabel = "Close", withoutClose = false, ...props }: DialogContentProps) {
  const close = withoutClose ? null : <DialogClose>{closeLabel}</DialogClose>;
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
