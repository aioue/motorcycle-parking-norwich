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

export function buildQuery(config) {
  return (
    `[out:json][timeout:25];\n` +
    `area(${areaId(config.relationId)})->.searchArea;\n` +
    `nwr${config.tagFilter}(area.searchArea);\n` +
    `out geom;`
  );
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
      const geojson = toGeoJSON(json);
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

export function toGeoJSON(json) {
  const features = sortFeatures((json.elements || []).map(elementToFeature).filter(Boolean));
  return {
    type: "FeatureCollection",
    osm_timestamp: (json.osm3s && json.osm3s.timestamp_osm_base) || null,
    features,
  };
}
