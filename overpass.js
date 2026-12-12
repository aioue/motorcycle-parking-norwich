// Used only by scripts/fetch-data.mjs. The page does not import it: it reads the saved copy.
// No dependencies.
// Asks the Overpass service for OpenStreetMap data and turns the answer into GeoJSON.

// Used only when config.js has no overpassEndpoints. The real list, in the order it is
// tried, lives in config.js. Some mirrors answer HTTP 200 with an error page or with
// zero results because they lack area data, so every answer is checked below.
export const DEFAULT_ENDPOINTS = ["https://overpass-api.de/api/interpreter"];

// Overpass area ids are the relation id plus 3600000000.
export function areaId(relationId) {
  return 3600000000 + Number(relationId);
}

// The filters config.js asks for, in priority order: motorcycle parking first, so an object
// that matches both is kept as motorcycle parking. kind ends up in each feature's properties.
export function filtersOf(config) {
  const out = [{ kind: "motorcycle_parking", filter: config.tagFilter }];
  if (config.carParkFilter) out.push({ kind: "car_park", filter: config.carParkFilter });
  return out;
}

// What scripts/fetch-data.mjs stores as tag_filter and compares to decide whether the saved
// copy is for the same filter. With no carParkFilter it is exactly tagFilter, so a copy saved
// before carParkFilter existed still counts as the same filter. Adding, removing or changing
// carParkFilter changes the string, so the next run replaces the copy even with an empty answer.
export function filterKey(config) {
  return filtersOf(config).map((f) => f.filter).join(" + ");
}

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
    if (!m) throw new Error(`Cannot read tag filter near: ${s.slice(pos, pos + 30)}`);
    const [, bang, key, op, value] = m;
    if (bang && op) throw new Error(`Cannot read tag filter condition: ${m[0]}`);
    if (bang) conditions.push({ key, op: "missing" });
    else if (!op) conditions.push({ key, op: "has" });
    else conditions.push({ key, op: op === "=" ? "eq" : "ne", value });
    pos = re.lastIndex;
  }
  if (conditions.length === 0) throw new Error("tag filter has no conditions");
  return conditions;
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

// filters: [{ kind, conditions }]. The kind of the first filter the tags match, or null.
export function kindOf(tags, filters) {
  return filters.find((f) => matchesTags(tags, f.conditions))?.kind ?? null;
}

// One filter gives the plain query. Several give a union: Overpass runs every line in the
// brackets and returns the objects of all of them once. "out geom" gives ways and relations
// their bounds, which is where the centre of a car park (mostly a closed way) comes from.
export function buildQuery(config) {
  const filters = filtersOf(config);
  const head = `[out:json][timeout:25];\narea(${areaId(config.relationId)})->.searchArea;\n`;
  if (filters.length === 1) return head + `nwr${filters[0].filter}(area.searchArea);\nout geom;`;
  return head + `(\n${filters.map((f) => `  nwr${f.filter}(area.searchArea);\n`).join("")});\nout geom;`;
}

async function fetchOne(endpoint, query, timeoutMs, extraHeaders) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", ...extraHeaders },
      body: "data=" + encodeURIComponent(query),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error("answer is not JSON");
    }
    if (json && json.error) throw new Error("server error: " + String(json.error).slice(0, 120));
    if (!json || !Array.isArray(json.elements)) throw new Error("answer has no elements list");
    // Overpass reports some failures (such as running out of time) inside valid JSON.
    if (json.remark && /error|timed out|out of memory/i.test(json.remark)) {
      throw new Error("server remark: " + json.remark);
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

// Returns { geojson, endpoint }. Throws if no endpoint gives a usable answer.
// A mirror that answers with zero elements is remembered but the next one is still tried,
// because zero is also what a mirror without area data returns. If every endpoint says
// zero, the empty result is returned and the caller decides whether to trust it.
// endpoints are tried one at a time, in order, never in parallel. headers: extra request
// headers. scripts/fetch-data.mjs passes a User-Agent that names the project, which the
// public servers ask for.
export async function fetchGeoJSON(
  config,
  { timeoutMs = 30000, endpoints, log = () => {}, headers = {} } = {},
) {
  endpoints ||= config.overpassEndpoints?.length ? config.overpassEndpoints : DEFAULT_ENDPOINTS;
  const query = buildQuery(config);
  const errors = [];
  let empty = null;
  for (const endpoint of endpoints) {
    try {
      const json = await fetchOne(endpoint, query, timeoutMs, headers);
      const geojson = toGeoJSON(json, config);
      if (geojson.features.length > 0) return { geojson, endpoint };
      log(`${endpoint}: zero results, trying the next one`);
      empty ||= { geojson, endpoint };
    } catch (err) {
      const reason = err.name === "AbortError" ? "timed out" : err.message;
      log(`${endpoint}: ${reason}`);
      errors.push(`${endpoint}: ${reason}`);
    }
  }
  if (empty) return empty;
  throw new Error("No Overpass server gave a usable answer. " + errors.join("; "));
}

function ringIsClosed(coords) {
  if (coords.length < 4) return false;
  const a = coords[0];
  const b = coords[coords.length - 1];
  return a[0] === b[0] && a[1] === b[1];
}

function boundsCentre(bounds) {
  return [(bounds.minlon + bounds.maxlon) / 2, (bounds.minlat + bounds.maxlat) / 2];
}

function elementToFeature(el) {
  const properties = { osm_type: el.type, osm_id: el.id, tags: el.tags || {} };
  if (el.type === "node") {
    if (typeof el.lon !== "number" || typeof el.lat !== "number") return null;
    properties.center = [el.lon, el.lat];
    return { type: "Feature", properties, geometry: { type: "Point", coordinates: [el.lon, el.lat] } };
  }
  if (el.type === "way") {
    const coords = (el.geometry || []).filter(Boolean).map((p) => [p.lon, p.lat]);
    if (coords.length === 0) return null;
    properties.center = el.bounds ? boundsCentre(el.bounds) : coords[0];
    const geometry = ringIsClosed(coords)
      ? { type: "Polygon", coordinates: [coords] }
      : coords.length > 1
        ? { type: "LineString", coordinates: coords }
        : { type: "Point", coordinates: coords[0] };
    return { type: "Feature", properties, geometry };
  }
  if (el.type === "relation") {
    // Relation outlines are skipped. A point at the middle of the bounds is enough for a marker.
    if (!el.bounds) return null;
    const centre = boundsCentre(el.bounds);
    properties.center = centre;
    return { type: "Feature", properties, geometry: { type: "Point", coordinates: centre } };
  }
  return null;
}

// Stable order (type, then id) so saved files change only when the data changes.
// scripts/from-extract.mjs uses it too, so both sources give the same order.
const TYPE_ORDER = { node: 0, way: 1, relation: 2 };

export function sortFeatures(features) {
  return features.sort(
    (a, b) =>
      TYPE_ORDER[a.properties.osm_type] - TYPE_ORDER[b.properties.osm_type] ||
      a.properties.osm_id - b.properties.osm_id,
  );
}

// config (optional) decides each feature's kind from its tags. Without it every feature is
// "motorcycle_parking". A feature that matches no filter (cannot happen with a correct
// query) is also given the first kind.
// Overpass accepts filter syntax parseTagFilter does not read (regular expressions, for
// example). Such a filter must not break the refresh: it is skipped here, so its places get
// the first kind, instead of throwing and failing every server.
export function toGeoJSON(json, config) {
  const filters = filtersOf(config || { tagFilter: "" }).flatMap((f) => {
    if (!f.filter) return [{ kind: f.kind, conditions: [] }];
    try {
      return [{ kind: f.kind, conditions: parseTagFilter(f.filter) }];
    } catch {
      return [];
    }
  });
  if (filters.length === 0) filters.push({ kind: "motorcycle_parking", conditions: [] });
  const features = sortFeatures((json.elements || []).map(elementToFeature).filter(Boolean));
  for (const f of features) f.properties.kind = kindOf(f.properties.tags, filters) || filters[0].kind;
  return {
    type: "FeatureCollection",
    osm_timestamp: (json.osm3s && json.osm3s.timestamp_osm_base) || null,
    features,
  };
}
