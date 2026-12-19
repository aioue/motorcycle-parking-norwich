// Copies the page's words from config.js into index.html: the <title>, the description, the
// map's label and the marker key. Run with: node scripts/apply-config.mjs
//
// Why: app.js sets these when the page runs, but search engines and link previews (Reddit,
// WhatsApp, Slack) read index.html without running it, so a copy for Cambridge would preview
// as "Norwich". Both workflows run this script and commit index.html when it changes, so
// config.js stays the only file to edit.
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const escapeText = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s) => escapeText(s).replace(/"/g, "&quot;");

// Replaces exactly one match of `pattern` (which must have three groups: before, old value,
// after), or throws, so a changed index.html fails loudly instead of being left stale.
function replaceOne(html, pattern, value, what) {
  const matches = html.match(new RegExp(pattern.source, pattern.flags + "g"));
  if (!matches || matches.length !== 1) throw new Error(`index.html: expected one ${what}, found ${matches ? matches.length : 0}`);
  return html.replace(pattern, (_, before, _old, after) => before + value + after);
}

// Pure: returns index.html's text with config's words in place.
export function applyConfigToHtml(html, config) {
  let out = html;
  out = replaceOne(out, /(<title>)([^<]*)(<\/title>)/, escapeText(config.title), "<title>");
  if (config.description != null) {
    out = replaceOne(out, /(<meta name="description" content=")([^"]*)(">)/, escapeAttr(config.description), "description");
  }
  if (config.labels) {
    out = replaceOne(out, /(<div id="map" aria-label=")([^"]*)(")/, escapeAttr("Map of " + config.labels.main.toLowerCase()), "map label");
    out = replaceOne(out, /(<span id="legend-main">)([^<]*)(<\/span>)/, escapeText(config.labels.main), "legend-main");
    out = replaceOne(out, /(<span id="legend-shared">)([^<]*)(<\/span>)/, escapeText(config.labels.shared), "legend-shared");
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const config = (await import(pathToFileURL(resolve(root, "config.js")).href)).default;
  const path = resolve(root, "index.html");
  const html = await readFile(path, "utf8");
  const next = applyConfigToHtml(html, config);
  if (next === html) {
    console.log("index.html already matches config.js");
  } else {
    await writeFile(path, next);
    console.log("Updated index.html from config.js");
  }
}
