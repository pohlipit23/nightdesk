export class DestinationPagesError extends Error {
  constructor(what: string);
}
export interface DestinationRenderers {
  headTags(page: unknown): string;
  renderArticle(city: never, all: readonly never[]): string;
  hubArticle(all: readonly never[]): string;
  homeBody(all: readonly never[]): string;
  sitemapXml(pages: readonly never[], lastmod: string): string;
  llmsTxt(pages: readonly never[]): string;
  allPages(all: readonly never[]): unknown[];
}
export function destinationFiles(input: {
  bundle: Record<string, unknown>;
  cities: readonly { slug: string }[];
  render: DestinationRenderers;
  lastmod: string;
}): { indexHtml: string; files: { fileName: string; source: string }[] };
