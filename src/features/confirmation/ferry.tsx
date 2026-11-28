/** The ferry on the water between the near bank and the far shore: its place is the stay's state (paying, then booking). Scenery for the stage, hidden from assistive technology; the notice says it in words. */
export default function Ferry({ stage }: { stage: "paying" | "booking" }) {
  return (
    <div data-part="ferry" data-stage={stage} aria-hidden="true">
      <svg data-part="ferry-boat" viewBox="0 0 64 40" focusable="false">
        <path d="M2 24h60l-8 12H10z" fill="currentColor" />
        <path d="M32 6v18" stroke="currentColor" strokeWidth="2" />
        <circle data-part="ferry-lantern" cx="32" cy="8" r="3" />
      </svg>
      <span data-part="ferry-water" />
    </div>
  );
}
