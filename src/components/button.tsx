import { Button as SdkButton } from "@ui-sdk/react/button";
import type { ComponentProps } from "react";
import "./controls.css";

export type ButtonProps = ComponentProps<typeof SdkButton> & { variant?: "plain" | "primary" };

export function Button({ variant = "plain", ...props }: ButtonProps) {
  return <SdkButton data-variant={variant} {...props} />;
}
