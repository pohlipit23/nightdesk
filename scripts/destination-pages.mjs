// The file-writing core of the destinationPages() Vite plugin (.kiro/specs/destination-pages-seo, design component 3).
// Pure: it takes the client bundle, the city data, the renderers and the build date, and returns the rewritten home
// page and the files to emit. vite.config.ts passes in the TypeScript renderers from shared/destinations/, so this file
// needs no TypeScript loader and the node tests can run it over a fake bundle.

export class DestinationPagesError extends Error {
  /** @param {string} what */
  constructor(what) {
    super(`Destination pages: ${what}`);
    this.name = "DestinationPagesError";
  }
}

// Entry file names start with `index-` (vite.config.ts); the entry script is already on every page.
const ENTRY_CHUNK = /(^|\/)index-[^/]+\.js$/;
const TITLE = /<title>[^<]*<\/title>/;
const ROOT = '<div id="root"></div>';
// The search door's hints from firstSceneHints: its chunk modulepreloads and its CSS preloads.
const FIRST_SCENE_SCRIPT = /[ \t]*<link\b[^>]*\bdata-nd-first-scene\b[^>]*>\r?\n?/g;
const STYLE_PRELOAD = /[ \t]*<link\b(?=[^>]*\brel="preload")(?=[^>]*\bas="style")[^>]*>\r?\n?/g;

const sourceText = (source) => (typeof source === "string" ? source : new TextDecoder().decode(source));

/** The chunk's own JS (the chunk and its static imports, not the entry) and every CSS file they import. */
function chunkAssets(bundle, name) {
  // The route's own chunk is the dynamic entry of that name: a shared chunk split out of it may carry the same name.
  const chunk = Object.values(bundle).find((o) => o.type === "chunk" && o.isDynamicEntry && o.name === name);
  if (!chunk) throw new DestinationPagesError(`the ${name} chunk was not built`);
  const scripts = [];
  const styles = new Set();
  const walk = (fileName) => {
    const c = bundle[fileName];
    if (!c || c.type !== "chunk" || c.isEntry || ENTRY_CHUNK.test(fileName) || scripts.includes(fileName)) return;
    scripts.push(fileName);
    for (const css of c.viteMetadata?.importedCss ?? []) styles.add(css);
    for (const dep of c.imports ?? []) walk(dep);
  };
  walk(chunk.fileName);
  if (styles.size === 0) throw new DestinationPagesError(`the ${name} chunk has no CSS`);
  for (const css of styles) if (!bundle[css]) throw new DestinationPagesError(`${css} of the ${name} chunk is not in the bundle`);
  return { scripts, styles: [...styles] };
}

function withHead(html, head, page) {
  if (!TITLE.test(html)) throw new DestinationPagesError(`index.html has no <title> to replace for ${page}`);
  return html.replace(TITLE, () => head);
}

function withRoot(html, body, page) {
  if (!html.includes(ROOT)) throw new DestinationPagesError(`index.html has no empty ${ROOT} for ${page}`);
  return html.replace(ROOT, () => `<div id="root"><main id="main">${body}</main></div>`);
}

/** A static page: the home page's shell with the page's head, its own chunk instead of the door's, and its article. */
function staticPage(indexHtml, head, body, assets, page) {
  const html = indexHtml.replace(FIRST_SCENE_SCRIPT, "").replace(STYLE_PRELOAD, "");
  // A file the entry already links (Vite's own modulepreloads, the entry CSS) is not linked twice.
  const linked = (f) => html.includes(`href="/${f}"`);
  const links = [
    ...assets.scripts.filter((f) => !linked(f)).map((f) => `<link rel="modulepreload" crossorigin data-nd-first-scene href="/${f}">`),
    ...assets.styles.filter((f) => !linked(f)).map((f) => `<link rel="stylesheet" crossorigin href="/${f}">`),
  ].join("\n");
  if (!html.includes("</head>")) throw new DestinationPagesError(`index.html has no </head> for ${page}`);
  return withRoot(withHead(html, head, page).replace("</head>", () => `${links}\n</head>`), body, page);
}

/**
 * @param {{ bundle: Record<string, any>, cities: readonly any[], render: any, lastmod: string }} input
 * @returns {{ indexHtml: string, files: { fileName: string, source: string }[] }}
 */
export function destinationFiles({ bundle, cities, render, lastmod }) {
  const index = bundle["index.html"];
  if (!index || index.type !== "asset") throw new DestinationPagesError("index.html was not emitted");
  const indexHtml = sourceText(index.source);
  if (cities.length === 0) throw new DestinationPagesError("no cities to write");
  const pageAssets = chunkAssets(bundle, "destination-page");
  const hubAssets = chunkAssets(bundle, "destination-hub");

  const files = [
    { fileName: "hotels.html", source: staticPage(indexHtml, render.headTags({ kind: "hub" }), render.hubArticle(cities), hubAssets, "hotels.html") },
    ...cities.map((city) => {
      const fileName = `hotels/${city.slug}.html`;
      return { fileName, source: staticPage(indexHtml, render.headTags({ kind: "city", city }), render.renderArticle(city, cities), pageAssets, fileName) };
    }),
    { fileName: "sitemap.xml", source: render.sitemapXml(render.allPages(cities), lastmod) },
    { fileName: "llms.txt", source: render.llmsTxt(render.allPages(cities)) },
  ];
  // Every page and crawl file is checked, so a renderer that returns nothing fails the build by name (Requirement 3.2).
  for (const f of files) if (typeof f.source !== "string" || f.source.trim() === "") throw new DestinationPagesError(`${f.fileName} is empty`);

  const home = withRoot(withHead(indexHtml, render.headTags({ kind: "home" }), "index.html"), render.homeBody(cities), "index.html");
  return { indexHtml: home, files };
}
