// Saves a copy of the current OpenStreetMap data to data/parking.geojson.
// Run with: node scripts/fetch-data.mjs   (Node 20 or newer, no packages needed)
//
// Guard: a server that answers with zero results is often broken, not right. So an empty
// answer never replaces a saved copy that has features, as long as the saved copy is for
// the same place and the same filter. If config.js was changed to another place or filter
// (a fork), the saved copy is for something else and is replaced even by an empty answer.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fetchGeoJSON } from "../overpass.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// CONFIG_FILE and OUT_FILE exist so the guard can be tested without touching real files.
const configPath = process.env.CONFIG_FILE ? resolve(process.env.CONFIG_FILE) : resolve(root, "config.js");
const outPath = process.env.OUT_FILE ? resolve(process.env.OUT_FILE) : resolve(root, "data/parking.geojson");
const config = (await import(pathToFileURL(configPath).href)).default;

let existing = null;
try {
  existing = JSON.parse(await readFile(outPath, "utf8"));
} catch {
  // No saved copy yet, or it is unreadable: nothing to protect.
}

let result;
try {
  result = await fetchGeoJSON(config, {
    log: (m) => console.error(m),
    // overpass-api.de answers "permanently banned" to Node's default User-Agent ("node"),
    // checked 2026-12-12. A User-Agent that names the project gets normal answers.
    headers: { "User-Agent": `osm-parking-map (+${config.repoUrl})` },
  });
} catch (err) {
  console.error("Failed: " + err.message);
  process.exit(1);
}

const { geojson, endpoint } = result;
const sameArea =
  existing && existing.relation_id === config.relationId && existing.tag_filter === config.tagFilter;
if (geojson.features.length === 0 && existing && existing.features?.length > 0 && sameArea) {
  console.error(
    `Refusing to overwrite ${existing.features.length} saved features with zero from ${endpoint}. ` +
      "Same place and filter, so this is probably a broken server. Try again later.",
  );
  process.exit(2);
}

// osm_timestamp moves on every run, so rewriting an unchanged copy would make the daily
// workflow commit every day. Keep the file as it is when the spots themselves are the same.
if (sameArea && JSON.stringify(existing.features) === JSON.stringify(geojson.features)) {
  console.log(`No change: ${geojson.features.length} features, same as the saved copy (from ${endpoint})`);
  process.exit(0);
}

const out = {
  type: "FeatureCollection",
  relation_id: config.relationId,
  tag_filter: config.tagFilter,
  osm_timestamp: geojson.osm_timestamp,
  features: geojson.features,
};
await mkdir(dirname(outPath), { recursive: true });
await writeFile(outPath, JSON.stringify(out, null, 2) + "\n");
console.log(`Wrote ${out.features.length} features to ${outPath} (from ${endpoint}, data as of ${out.osm_timestamp})`);
