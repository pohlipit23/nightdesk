// The destinationPages() plugin core over a fake client bundle (.kiro/specs/destination-pages-seo, task 3,
// Requirements 3.1, 3.2, 3.4, 3.6, 4.1, 4.3, 9.2). The renderers and the city data are the real ones.
import { describe, expect, it } from "vitest";
import { CITIES } from "../shared/destinations/cities";
import { allPages, headTags, homeBody, hubArticle, llmsTxt, renderArticle, sitemapXml } from "../shared/destinations/render";
import { DestinationPagesError, destinationFiles } from "./destination-pages.mjs";

const render = { headTags, renderArticle, hubArticle, homeBody, sitemapXml, llmsTxt, allPages };
const LASTMOD = "2026-12-03";

// The shape of the built index.html: the entry, Vite's own preloads, the fonts and the search door's first-scene hints.
const INDEX = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Night Desk</title>
    <script type="module" crossorigin src="/assets/index-a.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/jsx-runtime-a.js">
    <link rel="stylesheet" crossorigin href="/assets/index-a.css">
    <link rel="preload" as="font" type="font/woff2" crossorigin="" href="/assets/newsreader-latin-400-normal-a.woff2">
    <link rel="modulepreload" crossorigin="" data-nd-first-scene="" href="/assets/search-door-a.js">
    <link rel="preload" as="style" crossorigin="" href="/assets/search-door-a.css">
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;

type Chunk = { type: "chunk"; name: string; fileName: string; isEntry: boolean; isDynamicEntry: boolean; imports: string[]; viteMetadata: { importedCss: Set<string> } };
const chunk = (name: string, fileName: string, opts: Partial<Omit<Chunk, "viteMetadata">> & { css?: string[] } = {}): Chunk => ({
  type: "chunk",
  name,
  fileName,
  isEntry: opts.isEntry ?? false,
  isDynamicEntry: opts.isDynamicEntry ?? false,
  imports: opts.imports ?? [],
  viteMetadata: { importedCss: new Set(opts.css ?? []) },
});
const asset = (fileName: string, source: string) => ({ type: "asset" as const, fileName, source });

function fakeBundle(): Record<string, unknown> {
  const parts = [
    asset("index.html", INDEX),
    chunk("index", "assets/index-a.js", { isEntry: true, imports: ["assets/jsx-runtime-a.js"] }),
    chunk("jsx-runtime", "assets/jsx-runtime-a.js"),
    chunk("search-door", "assets/search-door-a.js", { isDynamicEntry: true, css: ["assets/search-door-a.css"] }),
    // A shared chunk split out of the route under the same name, as Rolldown does: it carries the page CSS.
    chunk("destination-page", "assets/destination-page-shared.js", { imports: ["assets/index-a.js"], css: ["assets/destination-page-a.css"] }),
    chunk("destination-page", "assets/destination-page-route.js", { isDynamicEntry: true, imports: ["assets/destination-page-shared.js", "assets/jsx-runtime-a.js"] }),
    chunk("destination-hub", "assets/destination-hub-a.js", { isDynamicEntry: true, imports: ["assets/destination-page-shared.js"] }),
    asset("assets/destination-page-a.css", "article{}"),
    asset("assets/search-door-a.css", "door{}"),
  ];
  return Object.fromEntries(parts.map((p) => [p.fileName, p]));
}

const run = (bundle = fakeBundle()) => destinationFiles({ bundle, cities: CITIES, render, lastmod: LASTMOD });
const file = (name: string) => {
  const hit = run().files.find((f) => f.fileName === name);
  if (!hit) throw new Error(`${name} was not written`);
  return hit.source;
};
const hrefs = (html: string, rel: string) => [...html.matchAll(new RegExp(`<link[^>]*rel="${rel}"[^>]*href="([^"]+)"`, "g"))].map((m) => m[1]);

describe("destinationFiles", () => {
  it("writes the hub, one page per city, the sitemap and llms.txt, and nothing else", () => {
    const names = run().files.map((f) => f.fileName).sort();
    const expected = ["hotels.html", "llms.txt", "sitemap.xml", ...CITIES.map((c) => `hotels/${c.slug}.html`)].sort();
    expect(names).toEqual(expected);
    expect(names).toHaveLength(15);
  });

  it("gives each city page its own head and its article in #root", () => {
    for (const city of CITIES) {
      const html = file(`hotels/${city.slug}.html`);
      expect(html).toContain(headTags({ kind: "city", city }));
      expect(html).toContain(`<div id="root"><main id="main">${renderArticle(city, CITIES)}</main></div>`);
      expect(html).not.toContain("<title>Night Desk</title>");
      expect(html.match(/<title>/g)).toHaveLength(1);
      expect(html).toContain(`<link rel="canonical" href="https://nightdesk.09-09-09.com/hotels/${city.slug}">`);
      expect(html).not.toMatch(/noindex/);
    }
  });

  it("swaps the search door's hints for the page's own chunk and CSS, and keeps the entry and the fonts", () => {
    const html = file("hotels/london.html");
    const modules = hrefs(html, "modulepreload");
    expect(modules).toContain("/assets/destination-page-route.js");
    expect(modules).toContain("/assets/destination-page-shared.js");
    expect(modules.filter((h) => h === "/assets/jsx-runtime-a.js")).toHaveLength(1);
    expect(modules.some((h) => h.includes("search-door"))).toBe(false);
    expect(modules.some((h) => h.includes("index-a.js"))).toBe(false);
    expect(hrefs(html, "preload")).toEqual(["/assets/newsreader-latin-400-normal-a.woff2"]);
    expect(hrefs(html, "stylesheet")).toEqual(["/assets/index-a.css", "/assets/destination-page-a.css"]);
    expect(html).toContain('<script type="module" crossorigin src="/assets/index-a.js"></script>');
  });

  it("links the hub chunk on hotels.html, with the hub article", () => {
    const html = file("hotels.html");
    expect(hrefs(html, "modulepreload")).toContain("/assets/destination-hub-a.js");
    expect(hrefs(html, "modulepreload")).not.toContain("/assets/destination-page-route.js");
    expect(hrefs(html, "stylesheet")).toContain("/assets/destination-page-a.css");
    expect(html).toContain(headTags({ kind: "hub" }));
    expect(html).toContain(hubArticle(CITIES));
  });

  it("rewrites the home page's head and body and keeps its first-scene hints", () => {
    const home = run().indexHtml;
    expect(home).toContain(headTags({ kind: "home" }));
    expect(home).toContain(`<div id="root"><main id="main">${homeBody(CITIES)}</main></div>`);
    expect(home).not.toContain("<title>Night Desk</title>");
    expect(home).toContain('data-nd-first-scene="" href="/assets/search-door-a.js"');
    expect(home).toContain('href="/assets/search-door-a.css"');
    expect(home).not.toContain("destination-page");
  });

  it("writes the sitemap and llms.txt from the page list", () => {
    expect(file("sitemap.xml")).toBe(sitemapXml(allPages(CITIES), LASTMOD));
    expect(file("sitemap.xml").match(/<loc>/g)).toHaveLength(14);
    expect(file("llms.txt")).toBe(llmsTxt(allPages(CITIES)));
    expect(file("llms.txt")).toContain("/.well-known/search");
  });

  it("puts no inline executable script on a page", () => {
    for (const f of run().files.filter((x) => x.fileName.endsWith(".html"))) {
      for (const m of f.source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
        const attrs = m[1] ?? "";
        if (/type="application\/ld\+json"/.test(attrs)) continue;
        expect(attrs, f.fileName).toMatch(/\bsrc="/);
        expect(m[2], f.fileName).toBe("");
      }
    }
  });
});

describe("destinationFiles failures", () => {
  const without = (fileName: string) => {
    const bundle = fakeBundle();
    delete bundle[fileName];
    return bundle;
  };

  it("names a missing destination-page chunk", () => {
    expect(() => run(without("assets/destination-page-route.js"))).toThrow(new DestinationPagesError("the destination-page chunk was not built"));
  });

  it("names a missing destination-hub chunk", () => {
    expect(() => run(without("assets/destination-hub-a.js"))).toThrow(/the destination-hub chunk was not built/);
  });

  it("names a missing index.html", () => {
    expect(() => run(without("index.html"))).toThrow(/index\.html was not emitted/);
  });

  it("names a page chunk without CSS, and CSS that is not in the bundle", () => {
    expect(() => run(without("assets/destination-page-shared.js"))).toThrow(/the destination-page chunk has no CSS/);
    expect(() => run(without("assets/destination-page-a.css"))).toThrow(/destination-page-a\.css of the destination-page chunk is not in the bundle/);
  });

  it("names an index.html without an empty root or a title", () => {
    const noRoot = fakeBundle();
    noRoot["index.html"] = asset("index.html", INDEX.replace('<div id="root"></div>', "<div id=\"app\"></div>"));
    expect(() => run(noRoot)).toThrow(/no empty <div id="root"><\/div>/);
    const noTitle = fakeBundle();
    noTitle["index.html"] = asset("index.html", INDEX.replace("<title>Night Desk</title>", ""));
    expect(() => run(noTitle)).toThrow(/no <title> to replace/);
  });

  it("names an empty city list", () => {
    expect(() => destinationFiles({ bundle: fakeBundle(), cities: [], render, lastmod: LASTMOD })).toThrow(/no cities to write/);
  });
});
