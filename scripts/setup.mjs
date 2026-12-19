// Sets config.js up for a new place, so a copy needs no hand editing.
// The "set up my map" workflow runs it (.github/workflows/setup.yml). By hand:
//   PLACE="Cambridge, England" node scripts/setup.mjs
//   RELATION_ID=295355 node scripts/setup.mjs          (when the name finds the wrong place)
//   TITLE="Bike parking in Cambridge" ...               (optional: your own title)
//
// What it fills in:
// - relationId, placeName, the fallback map centre and zoom: from OpenStreetMap's search
//   service, Nominatim (one request, as its usage policy asks).
// - extract: the smallest Geofabrik download that contains the place, from Geofabrik's
//   index of regions (about 3.5 MB), or null when none does.
// - overpassEndpoints: drops the Britain-and-Ireland-only server outside those countries
//   and the Europe-only server outside Europe.
// - title and description, from labels.main and the place name.
// - info: null, so the new copy shows no council rules until someone writes them.
// Everything else in config.js (filters, labels, comments) is left as it is.
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pointInPolygon } from "./from-extract.mjs";

// The Britain-and-Ireland server answers for these countries (ISO codes, as Nominatim gives them).
const BRITISH_ISLES = new Set(["gb", "ie", "im", "je", "gg"]);
const ATOWNSEND = "https://overpass.atownsend.org.uk/api/interpreter";
const DRESEL = "https://ovp.dresel.systems/api/interpreter";

// First boundary or place relation in Nominatim's answer: the outline of a town or city.
// format=jsonv2 calls the field "category"; the older json format calls it "class".
export function pickRelation(results) {
  const kind = (r) => r.category ?? r.class;
  return (results ?? []).find((r) => r.osm_type === "relation" && (kind(r) === "boundary" || kind(r) === "place")) ?? null;
}

// Zoom that fits the place's box in a window about 1000 px wide (Web Mercator: at zoom z,
// 1000 px cover 360 * 1000 / (256 * 2^z) degrees of longitude). Latitude spans count 1.6
// times, roughly what they cover at British and European latitudes.
export function zoomForBox([south, north, west, east]) {
  const span = Math.max(Number(east) - Number(west), (Number(north) - Number(south)) * 1.6);
  if (!(span > 0)) return 13;
  return Math.min(16, Math.max(3, Math.floor(Math.log2((360 * 1000) / (256 * span)))));
}

function bboxArea(geometry) {
  const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of polys) for (const [x, y] of poly[0]) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return (maxX - minX) * (maxY - minY);
}

// Smallest Geofabrik region that contains the point [lon, lat], and whether it is in Europe
// (the region or one of its parents is "europe"). index is Geofabrik's index-v1.json.
export function pickExtract(index, point) {
  const byId = new Map(index.features.map((f) => [f.properties.id, f]));
  const hits = index.features.filter((f) => f.geometry && f.properties.urls?.pbf && pointInPolygon(point, f.geometry));
  if (hits.length === 0) return null;
  hits.sort((a, b) => bboxArea(a.geometry) - bboxArea(b.geometry));
  const best = hits[0];
  let inEurope = false;
  for (let f = best, n = 0; f && n < 10; f = byId.get(f.properties.parent), n++) {
    if (f.properties.id === "europe") inEurope = true;
  }
  return { id: best.properties.id, url: best.properties.urls.pbf, inEurope };
}

// Replaces exactly one match, or throws: a config.js that no longer looks as expected must
// fail the workflow, not be half rewritten.
function replaceOne(text, pattern, replacement, what) {
  const n = (text.match(new RegExp(pattern.source, pattern.flags + "g")) ?? []).length;
  if (n !== 1) throw new Error(`config.js: expected one ${what}, found ${n}`);
  return text.replace(pattern, replacement);
}

// Drops one Overpass server line, with the comment lines directly above it.
function dropEndpoint(text, url) {
  const lines = text.split("\n");
  const i = lines.findIndex((l) => l.includes(`"${url}"`));
  if (i < 0) return text;
  let start = i;
  while (start > 0 && lines[start - 1].trim().startsWith("//")) start--;
  lines.splice(start, i - start + 1);
  return lines.join("\n");
}

// Pure: returns config.js's text set up for the place described by `v`.
export function rewriteConfig(text, v) {
  const js = (s) => JSON.stringify(s);
  let t = text;
  t = replaceOne(t, /^( {2}title: )".*",$/m, `$1${js(v.title)},`, "title");
  t = replaceOne(t, /^( {2}description: )".*",$/m, `$1${js(v.description)},`, "description");
  t = replaceOne(t, /^( {2}placeName: )".*",$/m, `$1${js(v.placeName)},`, "placeName");
  t = replaceOne(t, /^( {2}relationId: )\d+,$/m, `$1${v.relationId},`, "relationId");
  t = replaceOne(t, /^( {2}fallbackCenter: )\[[^\]]*\],$/m, `$1[${v.center[0]}, ${v.center[1]}],`, "fallbackCenter");
  t = replaceOne(t, /^( {2}fallbackZoom: )\d+,$/m, `$1${v.zoom},`, "fallbackZoom");
  t = replaceOne(
    t,
    /^ {2}extract: (?:\{\n {4}url: "[^"]*",\n {2}\}|null),$/m,
    v.extractUrl ? `  extract: {\n    url: ${js(v.extractUrl)},\n  },` : "  extract: null,",
    "extract",
  );
  t = replaceOne(t, /^ {2}info: (?:\{[\s\S]*?\n {2}\}|null),$/m, "  info: null,", "info");
  if (!v.britishIsles) t = dropEndpoint(t, ATOWNSEND);
  if (!v.inEurope) t = dropEndpoint(t, DRESEL);
  return t;
}

async function getJSON(url, userAgent) {
  const res = await fetch(url, { headers: { "User-Agent": userAgent } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const configPath = resolve(root, "config.js");
  const config = (await import(pathToFileURL(configPath).href)).default;
  const place = (process.env.PLACE ?? "").trim();
  const relationInput = (process.env.RELATION_ID ?? "").trim().replace(/^r(elation)?\/?/i, "");
  if (!place && !relationInput) {
    console.error("Give a place name (PLACE) or an OpenStreetMap relation id (RELATION_ID).");
    process.exit(1);
  }
  const repo = process.env.GITHUB_REPOSITORY ? `https://github.com/${process.env.GITHUB_REPOSITORY}` : "local run";
  // Nominatim's usage policy asks for a User-Agent that names the application.
  const userAgent = `osm-parking-map setup (+${repo})`;
  const nominatim = "https://nominatim.openstreetmap.org";

  let hit;
  if (relationInput) {
    if (!/^\d+$/.test(relationInput)) {
      console.error(`Relation id must be a number, got "${relationInput}".`);
      process.exit(1);
    }
    [hit] = await getJSON(`${nominatim}/lookup?osm_ids=R${relationInput}&format=jsonv2&addressdetails=1`, userAgent);
    if (!hit) {
      console.error(`OpenStreetMap has no relation ${relationInput}.`);
      process.exit(1);
    }
  } else {
    const results = await getJSON(`${nominatim}/search?q=${encodeURIComponent(place)}&format=jsonv2&addressdetails=1&limit=10`, userAgent);
    hit = pickRelation(results);
    if (!hit) {
      console.error(
        `Found no town or city boundary for "${place}". Check the spelling, add the county or ` +
          `country (for example "Cambridge, England"), or give the relation id instead (see README).`,
      );
      process.exit(1);
    }
  }

  const lat = Number(hit.lat), lon = Number(hit.lon);
  const name = hit.name || place;
  const country = hit.address?.country_code ?? "";
  console.log(`Place: ${hit.display_name} (relation ${hit.osm_id}, country ${country || "unknown"})`);

  let extract = null;
  try {
    extract = pickExtract(await getJSON("https://download.geofabrik.de/index-v1.json", userAgent), [lon, lat]);
  } catch (err) {
    console.error("Could not read Geofabrik's index, so the backup download is switched off: " + err.message);
  }
  // Without the index, Europe is unknown: keep the Europe-only server only for the British Isles.
  const inEurope = extract ? extract.inEurope : BRITISH_ISLES.has(country);
  console.log(`Backup download: ${extract ? extract.url : "none"}`);

  const main = config.labels?.main ?? "Motorcycle parking";
  const values = {
    title: (process.env.TITLE ?? "").trim() || `${main} in ${name}`,
    description: `Map of ${main.toLowerCase()} in ${name}, from OpenStreetMap. Anyone can fix or add a spot.`,
    placeName: name,
    relationId: Number(hit.osm_id),
    center: [Number(lat.toFixed(4)), Number(lon.toFixed(4))],
    zoom: hit.boundingbox ? zoomForBox(hit.boundingbox) : 13,
    extractUrl: extract?.url ?? null,
    britishIsles: BRITISH_ISLES.has(country),
    inEurope,
  };
  const before = await readFile(configPath, "utf8");
  await writeFile(configPath, rewriteConfig(before, values));
  console.log(`Set up config.js: "${values.title}", relation ${values.relationId}, centre ${values.center.join(", ")}, zoom ${values.zoom}`);
}
