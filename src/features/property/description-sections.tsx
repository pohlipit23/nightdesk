// The hotel's descriptions as headed sections (R05.1.3): Overview, Rooms, Dining, Location, Amenities first,
// then any other key in the order received, headed by the key in sentence case. The text is the partner's,
// as plain text (the Worker strips markup; React renders text nodes only, R05.1.4).
import { descriptionHeading, KNOWN_DESCRIPTIONS } from "./copy";
import type { DescriptionSectionsProps } from "./types";

export interface DescriptionSection {
  key: string;
  heading: string;
  text: string;
}

const KNOWN_KEYS = new Set(KNOWN_DESCRIPTIONS.map((d) => d.key));

/** The sections to show, in order; a key with no text has no section. */
export function orderedSections(descriptions: Record<string, string>): DescriptionSection[] {
  const has = (key: string) => Object.hasOwn(descriptions, key) && typeof descriptions[key] === "string" && descriptions[key].trim() !== "";
  const known = KNOWN_DESCRIPTIONS.filter((d) => has(d.key)).map((d) => ({ key: d.key, heading: d.heading, text: descriptions[d.key]!.trim() }));
  const others = Object.keys(descriptions)
    .filter((key) => !KNOWN_KEYS.has(key) && has(key))
    .map((key) => ({ key, heading: descriptionHeading(key), text: descriptions[key]!.trim() }));
  return [...known, ...others];
}

export function DescriptionSections({ descriptions, headingLevel = 3 }: DescriptionSectionsProps & { headingLevel?: 3 | 4 }) {
  const Heading = `h${headingLevel}` as const;
  return (
    <>
      {orderedSections(descriptions).map((section) => (
        <section key={section.key} data-part="description">
          <Heading data-part="section-heading">{section.heading}</Heading>
          <p>{section.text}</p>
        </section>
      ))}
    </>
  );
}

export default DescriptionSections;
