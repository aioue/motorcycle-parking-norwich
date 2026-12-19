// Checks the pure parts of scripts/setup.mjs and scripts/apply-config.mjs against the real
// config.js and index.html. Needs no network. Run with: node tests/setup.test.mjs
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { pickRelation, zoomForBox, pickExtract, rewriteConfig } from "../scripts/setup.mjs";
import { applyConfigToHtml } from "../scripts/apply-config.mjs";

let n = 0;
const test = async (name, fn) => {
  await fn();
  n++;
  console.log("ok - " + name);
};
const configText = readFileSync(new URL("../config.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

// Loads a config.js text as a module, the way the page and scripts do.
async function load(text) {
  const dir = mkdtempSync(join(tmpdir(), "cfg-"));
  writeFileSync(join(dir, "config.js"), text);
  return (await import(pathToFileURL(join(dir, "config.js")).href)).default;
}

const cambridge = {
  title: "Motorcycle parking in Cambridge",
  description: "Map of motorcycle parking in Cambridge, from OpenStreetMap. Anyone can fix or add a spot.",
  placeName: "Cambridge",
  relationId: 295355,
  center: [52.1976, 0.1392],
  zoom: 13,
  extractUrl: "https://download.geofabrik.de/europe/united-kingdom/england/cambridgeshire-latest.osm.pbf",
  britishIsles: true,
  inEurope: true,
};

await test("pickRelation: first boundary or place relation (jsonv2 category, or json class)", () => {
  assert.equal(pickRelation([{ osm_type: "node", category: "place" }, { osm_type: "relation", category: "highway" }]), null);
  const r = { osm_type: "relation", category: "boundary", osm_id: 1 };
  assert.equal(pickRelation([{ osm_type: "way", category: "boundary" }, r]), r);
  const old = { osm_type: "relation", class: "place", osm_id: 2 };
  assert.equal(pickRelation([old]), old);
  assert.equal(pickRelation(undefined), null);
});
await test("zoomForBox: Norwich-sized box gives 13, bigger boxes zoom out", () => {
  assert.equal(zoomForBox(["52.59", "52.69", "1.20", "1.36"]), 13);
  assert.ok(zoomForBox(["51.28", "51.69", "-0.51", "0.33"]) < 13); // London
  assert.equal(zoomForBox(["0", "0", "0", "0"]), 13);
});
await test("pickExtract: smallest region containing the point, and Europe from the parents", () => {
  const sq = (x0, y0, x1, y1) => ({ type: "Polygon", coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] });
  const index = {
    features: [
      { properties: { id: "europe", urls: { pbf: "e" } }, geometry: sq(-10, 35, 40, 70) },
      { properties: { id: "england", parent: "great-britain", urls: { pbf: "en" } }, geometry: sq(-6, 50, 2, 56) },
      { properties: { id: "great-britain", parent: "europe", urls: { pbf: "gb" } }, geometry: sq(-8, 49, 2, 61) },
      { properties: { id: "norfolk", parent: "england", urls: { pbf: "nf" } }, geometry: sq(0, 52, 2, 53) },
      { properties: { id: "us", urls: { pbf: "us" } }, geometry: sq(-125, 25, -66, 49) },
    ],
  };
  assert.deepEqual(pickExtract(index, [1.3, 52.6]), { id: "norfolk", url: "nf", inEurope: true });
  assert.deepEqual(pickExtract(index, [-100, 40]), { id: "us", url: "us", inEurope: false });
  assert.equal(pickExtract(index, [150, -30]), null);
});
await test("rewriteConfig: a British place keeps every server and sets each value", async () => {
  const c = await load(rewriteConfig(configText, cambridge));
  assert.equal(c.title, cambridge.title);
  assert.equal(c.description, cambridge.description);
  assert.equal(c.placeName, "Cambridge");
  assert.equal(c.relationId, 295355);
  assert.deepEqual(c.fallbackCenter, [52.1976, 0.1392]);
  assert.equal(c.fallbackZoom, 13);
  assert.equal(c.extract.url, cambridge.extractUrl);
  assert.equal(c.info, null);
  const orig = await load(configText);
  assert.deepEqual(c.overpassEndpoints, orig.overpassEndpoints);
  assert.equal(c.tagFilter, orig.tagFilter);
  assert.deepEqual(c.labels, orig.labels);
  assert.equal(c.repoUrl, null);
});
await test("rewriteConfig: outside Europe drops both regional servers and their comments", async () => {
  const text = rewriteConfig(configText, { ...cambridge, britishIsles: false, inEurope: false, extractUrl: null });
  const c = await load(text);
  assert.ok(!c.overpassEndpoints.some((u) => u.includes("atownsend") || u.includes("dresel")));
  assert.equal(c.overpassEndpoints.length, 3);
  assert.ok(!text.includes("Britain and Ireland only"));
  assert.ok(!text.includes("Europe only"));
  assert.equal(c.extract, null);
});
await test("rewriteConfig: runs again on its own output (a second set-up)", async () => {
  const once = rewriteConfig(configText, { ...cambridge, extractUrl: null });
  const twice = rewriteConfig(once, { ...cambridge, placeName: "Ely", relationId: 1 });
  const c = await load(twice);
  assert.equal(c.placeName, "Ely");
  assert.equal(c.extract.url, cambridge.extractUrl);
});
await test("rewriteConfig: quotes in names are escaped", async () => {
  const c = await load(rewriteConfig(configText, { ...cambridge, title: 'Parking "in" Bath', placeName: "St John's" }));
  assert.equal(c.title, 'Parking "in" Bath');
  assert.equal(c.placeName, "St John's");
});
await test("applyConfigToHtml: Norwich's config matches index.html", async () => {
  assert.equal(applyConfigToHtml(html, await load(configText)), html);
});
await test("applyConfigToHtml: a Cambridge config rewrites title, description, label and key", async () => {
  const c = await load(rewriteConfig(configText, cambridge));
  const out = applyConfigToHtml(html, { ...c, labels: { main: "Bike <parking>", shared: 'Shed "P"' } });
  assert.ok(out.includes("<title>Motorcycle parking in Cambridge</title>"));
  assert.ok(out.includes(`content="${cambridge.description}"`));
  assert.ok(out.includes('aria-label="Map of bike &lt;parking&gt;"'));
  assert.ok(out.includes('<span id="legend-main">Bike &lt;parking&gt;</span>'));
  assert.ok(out.includes('<span id="legend-shared">Shed "P"</span>'));
  assert.ok(!out.includes("Norwich"));
});
await test("applyConfigToHtml: a changed index.html fails loudly", () => {
  assert.throws(() => applyConfigToHtml(html.replace("<title>", "<title data-x>"), { title: "x" }), /expected one <title>/);
});

console.log(`${n} tests passed`);
