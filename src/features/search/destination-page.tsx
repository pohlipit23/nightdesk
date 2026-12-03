// /hotels/:city (.kiro/specs/destination-pages-seo, design component 6). The article is the same string the static
// page carries (scripts/destination-pages.mjs), so a crawler and a guest read the same bytes. The SPA adds what needs
// it: the search door in the article's form slot, the hero's scenery in the hero band, and the walls behind it all.
// Both go in through portals, so React never rewrites the article's own markup.
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useParams } from "react-router";
import { CITIES, type City } from "../../../shared/destinations/cities";
import { renderArticle } from "../../../shared/destinations/render";
import NotFound from "../../app/NotFound";
import { useRouteAnnouncer } from "../../app/use-route-announcer";
import type { SearchState } from "../../lib/handoff/search-url";
import { useFrightView } from "../../theme/fright";
import { cardHref } from "./destination-search";
import { DestinationScenery } from "./destination-scenery";
import { DestinationSearchForm } from "./destination-search-form";
import { useBoard } from "./use-board";
import { useInAppLinks } from "./use-in-app-links";
import "./search-door.css";
import "./destination-page.css";

export default function DestinationPage() {
  const { city: slug } = useParams();
  const city = CITIES.find((c) => c.slug === slug);
  return city ? <Destination key={city.slug} city={city} /> : <NotFound />;
}

const CARD_LINKS = '[data-part="sample-hotels"] a[href^="/hotel/"]';

/** The property id of a card link (`/hotel/<id>`, with or without a query). */
function cardId(a: HTMLAnchorElement): string | null {
  const segment = (a.getAttribute("href") ?? "").split("?")[0]?.split("/")[2];
  if (!segment) return null;
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

function Destination({ city }: { city: City }) {
  useRouteAnnouncer(city.name);
  const { presentation } = useFrightView();
  const board = useBoard();
  const articleRef = useRef<HTMLDivElement>(null);
  useInAppLinks(articleRef);
  const [slots, setSlots] = useState<{ form: HTMLElement; hero: HTMLElement } | null>(null);
  const html = useMemo(() => renderArticle(city, CITIES), [city]);

  // The article is in the DOM from this commit; its slots take the portals before the first paint.
  useLayoutEffect(() => {
    const root = articleRef.current;
    const form = root?.querySelector<HTMLElement>('[data-part="form-slot"]');
    const hero = root?.querySelector<HTMLElement>(".hero");
    if (form && hero) setSlots({ form, hero });
  }, [html]);

  // The slot is the door's own element (search-door.css reads these, as on `/`).
  useLayoutEffect(() => {
    if (!slots) return;
    slots.form.setAttribute("data-presentation", presentation);
    slots.form.setAttribute("aria-labelledby", "door-h");
    if (board) slots.form.setAttribute("data-board", "");
    else slots.form.removeAttribute("data-board");
  }, [slots, presentation, board]);

  const onStayChange = useCallback((stay: Partial<SearchState> | null) => {
    for (const a of articleRef.current?.querySelectorAll<HTMLAnchorElement>(CARD_LINKS) ?? []) {
      const id = cardId(a);
      if (id !== null) a.setAttribute("href", cardHref(id, stay));
    }
  }, []);

  return (
    <div data-part="destination-page">
      <DestinationScenery layer="walls" />
      {/* Safe: the string is our own committed copy from shared/destinations/, every value in it goes through
          escapeHtml in the renderer, and no partner or guest text reaches it. It is the same string as the static
          page's article, so the SPA's first render does not change the article text (Requirement 3.7). */}
      <div ref={articleRef} data-part="destination-article" dangerouslySetInnerHTML={{ __html: html }} />
      {slots && createPortal(<DestinationScenery layer="hero" />, slots.hero)}
      {slots && createPortal(<DestinationSearchForm city={city} onStayChange={onStayChange} />, slots.form)}
    </div>
  );
}
