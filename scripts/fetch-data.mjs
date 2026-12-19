// Saves a copy of the current OpenStreetMap data to data/parking.geojson.
// Run with: node scripts/fetch-data.mjs   (Node 20 or newer, no packages needed)
//
// Where the data comes from:
//   1. The Overpass servers in config.overpassEndpoints, one after another.
//   2. If all of them fail: the Geofabrik download in config.extract (scripts/from-extract.mjs),
//      which needs osmium-tool. Set DATA_SOURCE=extract to skip Overpass and go straight there.
//
// Exit codes: 0 written or unchanged. 1 failed. 2 refused (see the guard below).
// 3 every Overpass server failed and the extract could not be tried because osmium is not
// installed. The workflow installs osmium on 3 and runs again with DATA_SOURCE=extract.
//
// Guard: a server that answers with zero results is often broken, not right. So an empty
// answer never replaces a saved copy that has features, as long as the saved copy is for
// the same place and the same filter (tagFilter plus carParkFilter, compared as one string). If config.js was changed to another place or filter
// (a fork), the saved copy is for something else and is replaced even by an empty answer.
//
// The hourly workflow also needs a commit about once a week: the page shows the date of the
// data, and GitHub turns off scheduled workflows after 60 days without repository activity.
// So the file is rewritten when the spots change, or when the saved date is over 7 days old.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fetchGeoJSON, filterKey } from "../overpass.js";
import { fetchFromExtract, osmiumAvailable } from "./from-extract.mjs";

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

const log = (m) => console.error(m);
// The repository this copy lives in. config.repoUrl wins when set. Otherwise GitHub Actions
// names the repository the job runs in (GITHUB_REPOSITORY), so a copy made from this one
// links to itself without editing anything. Saved in the data file as repo_url, where the
// page reads it for the About link. Null on a local run with no repoUrl.
const repoUrl =
  config.repoUrl ||
  (process.env.GITHUB_REPOSITORY
    ? `${process.env.GITHUB_SERVER_URL || "https://github.com"}/${process.env.GITHUB_REPOSITORY}`
    : null);
// overpass-api.de answers "permanently banned" to Node's default User-Agent ("node"),
// checked 2026-12-12. A User-Agent that names the project gets normal answers.
const userAgent = repoUrl ? `osm-parking-map (+${repoUrl})` : "osm-parking-map";
const wantExtract = process.env.DATA_SOURCE === "extract";

let result;
let source;
if (!wantExtract) {
  try {
    // 120 s per server: overpass-api.de took 31 s on 2026-12-12. One server at a time.
    result = await fetchGeoJSON(config, { timeoutMs: 120000, log, headers: { "User-Agent": userAgent } });
    source = "overpass";
  } catch (err) {
    console.error("Failed: " + err.message);
    if (!config.extract?.url) process.exit(1);
    if (!osmiumAvailable()) {
      console.error("Every Overpass server failed. osmium is not installed, so the extract cannot be tried.");
      process.exit(3);
    }
  }
}
if (!result) {
  try {
    result = await fetchFromExtract(config, { log, userAgent });
    source = "extract";
  } catch (err) {
    console.error("Failed to use the extract: " + err.message);
    process.exit(1);
  }
}

const { geojson } = result;
const endpoint = result.endpoint ?? result.url; // where the data came from, for messages and source_url
// One line per run on what came back, so a log shows whether both sources agree.
console.log(
  `Got ${geojson.features.length} features from ${source} (${endpoint}), data as of ${geojson.osm_timestamp}; ` +
    `same spots as the saved copy: ${JSON.stringify(existing?.features) === JSON.stringify(geojson.features)}`,
);
{
  const ids = (fc) => new Set((fc?.features ?? []).map((f) => `${f.properties.osm_type}/${f.properties.osm_id}`));
  const now = ids(geojson), saved = ids(existing);
  const missing = [...saved].filter((i) => !now.has(i)), extra = [...now].filter((i) => !saved.has(i));
  if (missing.length || extra.length) console.log(`Not in this result: ${missing.join(" ") || "none"}. New in this result: ${extra.join(" ") || "none"}`);
}
const sameArea =
  existing && existing.relation_id === config.relationId && existing.tag_filter === filterKey(config);
if (geojson.features.length === 0 && existing && existing.features?.length > 0 && sameArea) {
  console.error(
    `Refusing to overwrite ${existing.features.length} saved features with zero from ${endpoint}. ` +
      "Same place and filter, so this is probably a broken server. Try again later.",
  );
  process.exit(2);
}

// osm_timestamp moves on every run, so rewriting an unchanged copy would make the hourly
// workflow commit every hour. Keep the file as it is when the spots themselves are the same,
// except for the weekly refresh: when the saved date is over 7 days old and the new data is
// newer, write it anyway. If the source gives no date there is nothing newer to write.
const WEEK_MS = 7 * 24 * 3600 * 1000;
const savedTime = Date.parse(existing?.osm_timestamp ?? "");
const newTime = Date.parse(geojson.osm_timestamp ?? "");
// The Geofabrik download can be up to a day behind Overpass. When Overpass is down for an
// hour, do not swap a newer saved copy for older extract data (it would flip back an hour
// later). An extract with no date cannot be shown to be newer, so it is not used over data.
// A different repo_url (a new copy, or repoUrl changed) always gets written, so the About link
// moves to the right repository on the first run even when the spots are the same.
const sameRepo = (existing?.repo_url ?? null) === repoUrl;
if (source === "extract" && sameArea && sameRepo && existing?.features?.length > 0 &&
    (isNaN(newTime) || (!isNaN(savedTime) && newTime <= savedTime))) {
  console.log(`Keeping the saved copy: it is newer than the extract (${existing.osm_timestamp} vs ${geojson.osm_timestamp})`);
  process.exit(0);
}
const stale = !isNaN(newTime) && (isNaN(savedTime) || (newTime > savedTime && Date.now() - savedTime > WEEK_MS));
if (sameArea && sameRepo && !stale && JSON.stringify(existing.features) === JSON.stringify(geojson.features)) {
  console.log(`No change: ${geojson.features.length} features, same as the saved copy (from ${endpoint})`);
  process.exit(0);
}

const out = {
  type: "FeatureCollection",
  relation_id: config.relationId,
  tag_filter: filterKey(config), // tagFilter, then " + carParkFilter" when set
  repo_url: repoUrl, // the page's About link; see repoUrl above
  osm_timestamp: geojson.osm_timestamp,
  source, // "overpass" or "extract". The page does not care which.
  source_url: endpoint,
  features: geojson.features,
};
await mkdir(dirname(outPath), { recursive: true });
await writeFile(outPath, JSON.stringify(out, null, 2) + "\n");
console.log(`Wrote ${out.features.length} features to ${outPath} (from ${endpoint}, data as of ${out.osm_timestamp})`);
