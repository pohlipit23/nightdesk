// The gallery shows the confirmation email in a frame that is in the Tab order, and its booking link points at an invented
// address. An empty sandbox does not stop a frame navigating itself, so a keyboard press on that link would replace the
// preview with a failed page. For the preview only, anchors become plain spans (same attributes minus the href, so the
// link keeps its look); the email the app sends is built elsewhere and keeps its real link.

const ANCHOR_OPEN = /<a\b([^>]*)>/gi;
const HREF = /\s+href\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const ANCHOR_CLOSE = /<\/a\s*>/gi;

export function inertLinks(html: string): string {
  return html.replace(ANCHOR_OPEN, (_all, attributes: string) => `<span${attributes.replace(HREF, "")}>`).replace(ANCHOR_CLOSE, "</span>");
}