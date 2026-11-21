import { useEffect, useRef, useState } from "react";

export interface EmailPreviewProps {
  /** The email's html part, shown as the frame's own document. */
  html: string;
}

/**
 * The confirmation email, in a frame. An empty sandbox keeps scripts, forms and the top window out; the srcdoc has no
 * address of its own. The frame is a fixed-height scroll area, so it stays in the Tab order and shows a focus ring
 * (gallery.css): a keyboard guest can reach it and scroll the rows that do not fit, at a narrow width or a large zoom.
 *
 * Chromium never puts :focus or :focus-visible on a frame the keyboard has entered (focus moves into its document),
 * so the ring hangs on data-focused, set here from the one signal the page does get: document.activeElement is the
 * frame while the window blurs.
 */
export default function EmailPreview({ html }: EmailPreviewProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const sync = () => setFocused(document.activeElement === frame.current);
    window.addEventListener("blur", sync);
    window.addEventListener("focus", sync);
    document.addEventListener("focusin", sync);
    return () => {
      window.removeEventListener("blur", sync);
      window.removeEventListener("focus", sync);
      document.removeEventListener("focusin", sync);
    };
  }, []);
  return <iframe ref={frame} sandbox="" srcDoc={html} title="Confirmation email preview" data-focused={focused ? "" : undefined} />;
}