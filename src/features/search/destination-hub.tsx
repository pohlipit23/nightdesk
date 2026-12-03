// /hotels (.kiro/specs/destination-pages-seo). The lazy `destination-hub` chunk that scripts/destination-pages.mjs
// links from the static hotels.html: the hub's article, the walls behind it and the hero's scenery, as on a city page.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CITIES } from "../../../shared/destinations/cities";
import { HUB_TEXT, hubArticle } from "../../../shared/destinations/render";
import { useRouteAnnouncer } from "../../app/use-route-announcer";
import { DestinationScenery } from "./destination-scenery";
import { useInAppLinks } from "./use-in-app-links";
import "./destination-page.css";

export default function DestinationHub() {
  useRouteAnnouncer(HUB_TEXT.h1);
  const articleRef = useRef<HTMLDivElement>(null);
  useInAppLinks(articleRef);
  const [hero, setHero] = useState<HTMLElement | null>(null);
  const html = useMemo(() => hubArticle(CITIES), []);

  useLayoutEffect(() => {
    setHero(articleRef.current?.querySelector<HTMLElement>(".hero") ?? null);
  }, [html]);

  return (
    <div data-part="destination-page">
      <DestinationScenery layer="walls" />
      {/* Safe: our own committed copy, every value escaped by the renderer, no partner or guest text (as destination-page.tsx). */}
      <div ref={articleRef} data-part="destination-article" dangerouslySetInnerHTML={{ __html: html }} />
      {hero && createPortal(<DestinationScenery layer="hero" />, hero)}
    </div>
  );
}
