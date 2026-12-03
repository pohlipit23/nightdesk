// The scenery of the destination pages, concept B "The walls bleed" (.kiro/specs/destination-pages-seo, task 1, owner
// pick 2026-12-02; reference docs/design/destination-london.html). It carries no data: aria-hidden, never focusable, no
// press, and under the content (every panel, the door and the hotel band are opaque). One theme: it is drawn and moves
// at both fright levels (owner, 2026-12-02: "no lights on mode for the landing pages"). CSS and SVG only.
// `walls` is the page layer: blood running from the cornice the width of the page and a hand dragged down each side.
// `hero` sits in the hero band: the beating wash, three gashes with an eye in one, and the house's scrawl.
import "../../components/blood/blood-script.css";

// The drips along the cornice, in the 1200 by 700 drawing of the reference: x, width, length, and whether it is wet.
const DRIPS: readonly (readonly [number, number, number, boolean])[] = [
  [20, 7, 420, false],
  [64, 4, 250, true],
  [118, 9, 610, false],
  [176, 5, 330, false],
  [230, 6, 520, true],
  [300, 4, 200, false],
  [362, 8, 460, false],
  [420, 5, 680, true],
  [486, 6, 300, false],
  [548, 9, 560, false],
  [612, 4, 380, true],
  [676, 7, 640, false],
  [740, 5, 240, false],
  [806, 8, 500, true],
  [868, 4, 340, false],
  [930, 9, 600, false],
  [996, 5, 280, true],
  [1058, 7, 470, false],
  [1120, 4, 660, false],
  [1176, 6, 360, true],
];

const PALM =
  "M30 74 C 14 74, 8 62, 8 50 L 6 30 C 5 25, 12 24, 13 30 L 15 42 L 14 14 C 14 8, 21 8, 21 14 L 23 38 L 25 8 C 25 2, 32 2, 32 8 L 32 38 L 37 12 C 38 6, 45 7, 44 13 L 40 42 L 47 28 C 50 23, 56 26, 53 32 L 46 54 C 43 66, 40 74, 30 74 Z";
const LIP = "M20 0 C 30 60, 32 130, 20 200 C 10 130, 8 60, 20 0 Z";
const WIDE_LIP = "M20 0 C 34 60, 36 130, 20 200 C 6 130, 4 60, 20 0 Z";
/** The house's words, part of the scenery: never read out, never over content. */
const SCRAWL = "HELP US";

export function DestinationScenery({ layer }: { layer: "walls" | "hero" }) {
  if (layer === "walls") {
    return (
      <div data-part="walls" aria-hidden="true">
        <div className="cornice">
          <svg viewBox="0 0 1200 700" preserveAspectRatio="none" focusable="false">
            <rect className="base" x="0" y="0" width="1200" height="14" />
            {DRIPS.map(([x, w, h, wet]) => (
              <rect key={x} className={wet ? "drip wet" : "drip"} x={x} y="10" width={w} height={h} rx={w / 2} />
            ))}
          </svg>
        </div>
        {(["left", "right"] as const).map((side) => (
          <div key={side} className={`drag ${side}`}>
            <svg viewBox="0 0 60 76" focusable="false">
              <path className="palm" d={PALM} />
            </svg>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div data-part="hero-scene" aria-hidden="true">
      <div className="wash" />
      <div className="gash g1">
        <svg viewBox="0 0 40 200" preserveAspectRatio="none" focusable="false">
          <path className="lip open" d={LIP} />
        </svg>
      </div>
      <div className="gash g2">
        <svg viewBox="0 0 40 200" preserveAspectRatio="none" focusable="false">
          <path className="lip open" d={WIDE_LIP} />
          <ellipse className="white" cx="20" cy="96" rx="9" ry="14" />
          <ellipse className="iris" cx="20" cy="96" rx="6" ry="8" />
          <ellipse className="pupil" cx="20" cy="96" rx="2.5" ry="4" />
          <rect className="lid" x="10" y="82" width="20" height="28" />
        </svg>
      </div>
      <div className="gash g3">
        <svg viewBox="0 0 40 200" preserveAspectRatio="none" focusable="false">
          <path className="lip open" d={LIP} />
        </svg>
      </div>
      <div className="scrawl">
        <span>{SCRAWL}</span>
        <svg className="scrawl-drips" viewBox="0 0 300 120" preserveAspectRatio="none" focusable="false">
          <rect x="40" y="0" width="4" height="110" rx="2" />
          <rect x="128" y="0" width="5" height="80" rx="2.5" />
          <rect x="230" y="0" width="4" height="118" rx="2" />
        </svg>
      </div>
    </div>
  );
}

export default DestinationScenery;
