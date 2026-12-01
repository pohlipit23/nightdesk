// Post-deploy check: a live hashed asset must carry the immutable cache rule (public/_headers).
const base = (process.env.HEALTH_URL ?? "").replace(/\/$/, "");
if (!base) {
  console.error("HEALTH_URL is not set.");
  process.exit(1);
}
const html = await (await fetch(`${base}/`)).text();
const href = /(?:src|href)="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
if (!href) {
  console.error("No /assets/ script found in the live index.html.");
  process.exit(1);
}
const res = await fetch(`${base}${href}`, { method: "HEAD" });
const cache = res.headers.get("cache-control") ?? "";
console.log(`${href} -> ${res.status} cache-control: ${cache}`);
if (!res.ok || !/max-age=31536000/.test(cache) || !/immutable/.test(cache)) {
  console.error("The live asset does not carry the immutable cache rule.");
  process.exit(1);
}
