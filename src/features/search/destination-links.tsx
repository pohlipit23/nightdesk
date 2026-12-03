// The plain list of city pages on `/` (.kiro/specs/destination-pages-seo, Requirement 6.8): the same links the static
// home page carries (homeBody in shared/destinations/render.ts), with no costume. The names are kept here rather than
// read from CITIES so the search door's chunk does not carry the city guides; destination-links.test.tsx keeps the
// two lists equal.
import { Link } from "react-router";
import { destinationCopy } from "./copy";
import "./destination-links.css";

export const CITY_LINKS: readonly { slug: string; name: string }[] = [
  { slug: "bangkok", name: "Bangkok" },
  { slug: "london", name: "London" },
  { slug: "singapore", name: "Singapore" },
  { slug: "new-york", name: "New York" },
  { slug: "berlin", name: "Berlin" },
  { slug: "sydney", name: "Sydney" },
  { slug: "kuala-lumpur", name: "Kuala Lumpur" },
  { slug: "paris", name: "Paris" },
  { slug: "tokyo", name: "Tokyo" },
  { slug: "los-angeles", name: "Los Angeles" },
  { slug: "seattle", name: "Seattle" },
  { slug: "dubai", name: "Dubai" },
];

export function DestinationLinks() {
  return (
    <nav data-slot="destination-links" aria-labelledby="destination-links-h">
      <h2 id="destination-links-h">{destinationCopy.linksHeading}</h2>
      <ul>
        {CITY_LINKS.map((c) => (
          <li key={c.slug}>
            <Link to={`/hotels/${c.slug}`}>{destinationCopy.cityLink(c.name)}</Link>
          </li>
        ))}
        <li>
          <Link to="/hotels">{destinationCopy.allCities}</Link>
        </li>
      </ul>
    </nav>
  );
}

export default DestinationLinks;
