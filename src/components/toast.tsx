import { Toast, ToastAction, ToastDescription, ToastRegion, ToastTitle } from "@ui-sdk/react/toast";
import "./surfaces.css";

export { toast } from "@ui-sdk/react/toast";

export function ToastOutlet() {
  return (
    <ToastRegion>
      {() => (
        <Toast>
          <ToastTitle />
          <ToastDescription />
          <ToastAction />
        </Toast>
      )}
    </ToastRegion>
  );
}
