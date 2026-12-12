// Gets the same data as the Overpass query, but from a Geofabrik download of OpenStreetMap.
// Used by scripts/fetch-data.mjs when every Overpass server is down (or DATA_SOURCE=extract).
// Needs the osmium-tool program (Ubuntu: apt-get install osmium-tool) and curl.
// No Node packages. Commands are run without a shell, so nothing here is shell-quoted.
//
// Steps (osmium manual pages: https://docs.osmcode.org/osmium/latest/):
//   1. curl -L --fail the .pbf file into a temp folder.
//   2. osmium getid -r <pbf> r<relationId> -o boundary.osm.pbf
//        "-r, --add-referenced: Recursively find all objects referenced by the objects of
//        the given IDs" (osmium-getid). This keeps the ways and nodes of the border.
//   3. osmium export boundary.osm.pbf -f geojson -c export-config.json -o boundary.geojson
//        "Multipolygon and boundary relations will be translated into multipolygons"
//        (osmium-export). That gives the border of the place.
//   4. osmium tags-filter <pbf> nwr/<first condition> -o hits.osm.pbf
//        "Get objects matching at least one of the specified expressions" and "All objects
//        referenced from those objects will also be added" (osmium-tags-filter). The
//        referenced nodes are what lets the next step draw ways. "nwr/" means nodes, ways
//        and relations ("The object type(s) comes first, then a slash").
//   5. osmium export hits.osm.pbf -f geojsonseq -x print_record_separator=false -c ...
//        -f geojsonseq: "Each line ... contains one GeoJSON object".
//        print_record_separator=false: no RS (0x1e) character before each line.
//        The config file asks for the attributes type and id ("@type", "@id" in the output):
//        "By default none are exported" (osmium-export, ATTRIBUTES).
//        linear_tags false and area_tags true: a closed way becomes one area, not an area
//        and a linestring. Open ways are always linestrings. Nodes are points. Relations
//        tagged type=multipolygon or boundary become (multi)polygons. Objects with an
//        invalid shape are left out without an error.
//   6. osmium fileinfo -j <pbf>: the file header has option.osmosis_replication_timestamp,
//        the time of the newest data in the file (osmium-fileinfo, variable list).
//
// Only the first condition of config.tagFilter goes to osmium (its filter has no AND).
// The other conditions are checked here in JS. Only features whose centre is inside the
// border are kept. The result has the same shape as overpass.js gives.
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sortFeatures } from "../overpass.js";

// ---- Tag filter ----

// Reads Overpass tag filter syntax: ["k"="v"], ["k"!="v"], ["k"], [!"k"].
// Throws on anything else (for example regular expressions) instead of guessing.
export function parseTagFilter(text) {
  const re = /\s*\[\s*(!)?\s*"([^"]+)"\s*(?:(!?=)\s*"([^"]*)")?\s*\]/y;
  const conditions = [];
  let pos = 0;
  const s = String(text).trim();
  while (pos < s.length) {
    re.lastIndex = pos;
    const m = re.exec(s);
    if (!m) throw new Error(`Cannot read tagFilter near: ${s.slice(pos, pos + 30)}`);
    const [, bang, key, op, value] = m;
    if (bang && op) throw new Error(`Cannot read tagFilter condition: ${m[0]}`);
    if (bang) conditions.push({ key, op: "missing" });
    else if (!op) conditions.push({ key, op: "has" });
    else conditions.push({ key, op: op === "=" ? "eq" : "ne", value });
    pos = re.lastIndex;
  }
  if (conditions.length === 0) throw new Error("tagFilter has no conditions");
  return conditions;
}

// osmium's filter has no AND and no "tag is missing", so it gets the first condition that
// asks for a tag to be there. osmium cannot escape , * or = in keys and values.
export function osmiumExpression(conditions) {
  const c = conditions.find((x) => x.op === "eq" || x.op === "has");
  if (!c) throw new Error("tagFilter needs at least one condition that asks for a tag");
  for (const part of [c.key, c.value ?? ""]) {
    if (/[,*=]/.test(part)) throw new Error(`osmium cannot filter on "${part}" (has , * or =)`);
  }
  return c.op === "has" ? `nwr/${c.key}` : `nwr/${c.key}=${c.value}`;
}

export function matchesTags(tags, conditions) {
  return conditions.every((c) => {
    const has = Object.hasOwn(tags, c.key);
    if (c.op === "has") return has;
    if (c.op === "missing") return !has;
    if (c.op === "eq") return has && tags[c.key] === c.value;
    return !has || tags[c.key] !== c.value; // ne: Overpass also matches objects without the key
  });
}

// ---- Geometry ----

function inRing(pt, ring) {
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// pt is [lon, lat]. geometry is a GeoJSON Polygon or MultiPolygon. The first ring of a
// polygon is the outside, the others are holes.
export function pointInPolygon(pt, geometry) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some(([outer, ...holes]) => inRing(pt, outer) && !holes.some((h) => inRing(pt, h)));
}

function flatCoords(g) {
  if (g.type === "Point") return [g.coordinates];
  if (g.type === "LineString") return g.coordinates;
  if (g.type === "Polygon") return g.coordinates.flat();
  return g.coordinates.flat(2); // MultiPolygon
}

// Middle of the bounding box, like Overpass bounds in overpass.js.
export function boxCentre(geometry) {
  const pts = flatCoords(geometry);
  const lons = pts.map((p) => p[0]);
  const lats = pts.map((p) => p[1]);
  return [(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
}

// ---- Conversion ----

// One feature from osmium export (with "@type" and "@id") to the shape overpass.js makes.
// Returns null for shapes the page cannot show.
export function convertFeature(f) {
  const props = f.properties || {};
  const osm_type = props["@type"];
  if (!f.geometry || !["node", "way", "relation"].includes(osm_type)) return null;
  const tags = {};
  for (const [k, v] of Object.entries(props)) if (!k.startsWith("@")) tags[k] = v;
  const properties = { osm_type, osm_id: Number(props["@id"]), tags };
  const g = f.geometry;
  properties.center = g.type === "Point" ? g.coordinates : boxCentre(g);
  let geometry;
  if (osm_type === "relation") {
    // Like overpass.js: relation outlines are skipped, a point at the middle of the bounds is enough.
    geometry = { type: "Point", coordinates: properties.center };
  } else if (g.type === "Polygon") {
    geometry = { type: "Polygon", coordinates: [g.coordinates[0]] }; // outer ring only, like overpass.js
  } else if (g.type === "MultiPolygon" && g.coordinates.length > 0) {
    // osmium export writes every area as a MultiPolygon, even one made from a single closed
    // way. Without this branch areas were dropped (9 of 11 Norwich spots in CI, 2026-12-12).
    // Outer ring of the first polygon only, like overpass.js.
    geometry = { type: "Polygon", coordinates: [g.coordinates[0][0]] };
  } else if (g.type === "Point" || g.type === "LineString") {
    geometry = g;
  } else {
    return null;
  }
  return { type: "Feature", properties, geometry };
}

// features: the GeoJSON features from osmium export. boundary: Polygon or MultiPolygon.
export function convertFeatures(features, boundary, conditions) {
  const byKey = new Map();
  for (const f of features) {
    const out = convertFeature(f);
    if (!out) continue;
    if (!matchesTags(out.properties.tags, conditions)) continue;
    if (!pointInPolygon(out.properties.center, boundary)) continue;
    // A way can come out twice (area and linestring). Keep the area.
    const key = out.properties.osm_type + "/" + out.properties.osm_id;
    const old = byKey.get(key);
    if (!old || (old.geometry.type !== "Polygon" && out.geometry.type === "Polygon")) byKey.set(key, out);
  }
  return sortFeatures([...byKey.values()]);
}

export function findBoundary(featureCollection, relationId) {
  const f = (featureCollection.features || []).find(
    (x) =>
      x.properties?.["@type"] === "relation" &&
      Number(x.properties["@id"]) === Number(relationId) &&
      x.geometry &&
      (x.geometry.type === "Polygon" || x.geometry.type === "MultiPolygon"),
  );
  if (!f) {
    throw new Error(`The border of relation ${relationId} is not in the download, or could not be assembled`);
  }
  return f.geometry;
}

// ---- Running the tools ----

function run(cmd, args, log) {
  log(`$ ${cmd} ${args.join(" ")}`);
  return execFileSync(cmd, args, { stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024 }).toString();
}

export function osmiumAvailable() {
  try {
    execFileSync("osmium", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// Returns { geojson, url } like fetchGeoJSON in overpass.js (with url in place of endpoint).
export async function fetchFromExtract(config, { log = () => {}, userAgent = "osm-parking-map" } = {}) {
  const url = config.extract?.url;
  if (!url) throw new Error("config.extract.url is not set");
  const conditions = parseTagFilter(config.tagFilter);
  const expression = osmiumExpression(conditions);
  const dir = await mkdtemp(join(tmpdir(), "osm-extract-"));
  try {
    const pbf = join(dir, "extract.osm.pbf");
    const boundaryPbf = join(dir, "boundary.osm.pbf");
    const boundaryJson = join(dir, "boundary.geojson");
    const hitsPbf = join(dir, "hits.osm.pbf");
    const hitsSeq = join(dir, "hits.geojsonseq");
    const exportConfig = join(dir, "export-config.json");
    await writeFile(
      exportConfig,
      JSON.stringify({ attributes: { type: true, id: true }, linear_tags: false, area_tags: true }),
    );

    run("curl", ["-L", "--fail", "--silent", "--show-error", "--retry", "3", "--max-time", "900", "-A", userAgent, "-o", pbf, url], log);

    run("osmium", ["getid", "-r", "--no-progress", pbf, `r${config.relationId}`, "-o", boundaryPbf], log);
    run("osmium", ["export", "--no-progress", boundaryPbf, "-f", "geojson", "-c", exportConfig, "-o", boundaryJson], log);
    const boundary = findBoundary(JSON.parse(await readFile(boundaryJson, "utf8")), config.relationId);

    run("osmium", ["tags-filter", "--no-progress", pbf, expression, "-o", hitsPbf], log);
    run(
      "osmium",
      ["export", "--no-progress", "-e", hitsPbf, "-f", "geojsonseq", "-x", "print_record_separator=false", "-c", exportConfig, "-o", hitsSeq],
      log,
    );
    const lines = (await readFile(hitsSeq, "utf8")).split("\n").map((l) => l.replace(/\x1e/g, "").trim());
    const features = convertFeatures(
      lines.filter(Boolean).map((l) => JSON.parse(l)),
      boundary,
      conditions,
    );

    let osm_timestamp = null;
    try {
      const info = JSON.parse(run("osmium", ["fileinfo", "-j", pbf], log));
      osm_timestamp = info?.header?.option?.osmosis_replication_timestamp || null;
    } catch (err) {
      log(`Could not read the timestamp from the file header: ${err.message}`);
    }
    return { geojson: { type: "FeatureCollection", osm_timestamp, features }, url };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
