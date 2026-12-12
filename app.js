import config from "./config.js";
import { fetchGeoJSON } from "./overpass.js";

const L = window.L; // Leaflet, loaded by a plain script tag from vendor/leaflet/

document.title = config.title;
document.getElementById("title").textContent = config.title;
document.getElementById("about-link").href = config.repoUrl + "#readme";
const statusEl = document.getElementById("status");
const addLink = document.getElementById("add-link");

const map = L.map("map", { zoomControl: false }).setView(config.fallbackCenter, config.fallbackZoom);
// Zoom buttons sit bottom right so the title card has the top left to itself.
L.control.zoom({ position: "bottomright" }).addTo(map);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);

// The "OpenStreetMap" link opens the OSM editor at the spot the map is showing, to add a missing spot.
function updateAddLink() {
  const c = map.getCenter();
  const z = Math.max(16, Math.min(19, map.getZoom()));
  addLink.href = `https://www.openstreetmap.org/edit#map=${z}/${c.lat.toFixed(5)}/${c.lng.toFixed(5)}`;
}
map.on("moveend", updateAddLink);
updateAddLink();

// ---- Features ----
let layer = null;
let shown = null; // the FeatureCollection on the map, for the list
let markers = new Map(); // feature -> its marker, so a list row can open the popup
let shownKey = "";
let userMoved = false; // once the person pans or zooms, new data must not move the map
for (const ev of ["mousedown", "touchstart", "wheel", "keydown"]) {
  map.getContainer().addEventListener(ev, () => (userMoved = true), { passive: true });
}

function el(tag, text, attrs = {}) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text; // textContent: tag values are user-supplied
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

function yesNo(v) {
  if (v === "yes") return "yes";
  if (v === "no") return "no";
  return v;
}

function popupFor(feature) {
  const p = feature.properties;
  const t = p.tags || {};
  const box = el("div");
  box.appendChild(el("h2", t.name || "Motorcycle parking"));
  const line = (text) => box.appendChild(el("p", text));
  if (t.capacity) line(`Spaces: ${t.capacity}`);
  if (t.covered) line(`Covered: ${yesNo(t.covered)}`);
  else if (t.shelter) line(`Covered: ${yesNo(t.shelter)}`);
  if (t.fee === "no") line("Free");
  else if (t.fee === "yes") line("Fee: yes" + (t.charge ? ` (${t.charge})` : ""));
  else if (t.fee) line(`Fee: ${t.fee}`);
  if (t.motorcycle_parking) line(`Stands/rails: ${t.motorcycle_parking.replace(/_/g, " ")}`);
  if (t.access && t.access !== "yes") line(`Access: ${t.access}`);
  if (t.note) line(`Note: ${t.note}`);
  if (t.description) line(t.description);
  const [lon, lat] = p.center;
  const actions = box.appendChild(el("p", null, { class: "actions" }));
  const link = (text, href) => {
    actions.appendChild(el("a", text, { href, target: "_blank", rel: "noopener" }));
  };
  link("View on OpenStreetMap", `https://www.openstreetmap.org/${p.osm_type}/${p.osm_id}`);
  link("Edit", `https://www.openstreetmap.org/edit?${p.osm_type}=${p.osm_id}`);
  link("Directions", `https://www.openstreetmap.org/directions?to=${lat.toFixed(6)},${lon.toFixed(6)}`);
  return box;
}

function buildLayer(geojson) {
  const group = L.featureGroup();
  markers = new Map();
  for (const f of geojson.features) {
    const [lon, lat] = f.properties.center;
    const popup = () => popupFor(f);
    if (f.geometry.type !== "Point") {
      L.geoJSON(f, { style: { color: "#0b3d91", weight: 3, fillOpacity: 0.2 } })
        .bindPopup(popup)
        .addTo(group);
    }
    const label = f.properties.tags.capacity || "P";
    const icon = L.divIcon({
      className: "",
      html: `<div class="pin">${String(label).replace(/[^0-9A-Za-z]/g, "").slice(0, 3) || "P"}</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -15],
    });
    const marker = L.marker([lat, lon], { icon, title: f.properties.tags.name || "Motorcycle parking" })
      .bindPopup(popup)
      .addTo(group);
    markers.set(f, marker);
  }
  return group;
}

function show(geojson, source) {
  const key = JSON.stringify(geojson.features);
  if (key !== shownKey) {
    if (layer) layer.remove();
    layer = buildLayer(geojson).addTo(map);
    shownKey = key;
    shown = geojson;
    if (geojson.features.length && !userMoved) {
      map.fitBounds(layer.getBounds(), { padding: [50, 50], maxZoom: 17 });
    }
  }
  const n = geojson.features.length;
  const places = `${n} ${n === 1 ? "place" : "places"}`;
  if (source === "live") {
    statusEl.textContent = `${places} · live from OpenStreetMap`;
  } else {
    const d = geojson.osm_timestamp ? new Date(geojson.osm_timestamp) : null;
    const when = d && !isNaN(d) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "unknown date";
    statusEl.textContent = `${places} · saved copy from ${when}`;
  }
  updateList();
}

// ---- List of the spots in view ----
// Sits under the title card, in the #panel column. Open by default on wide screens; on phones it starts folded
// so it does not hide the map, and folds again after a row is tapped.
const listEl = document.getElementById("list");
const listToggle = document.getElementById("list-toggle");
const listBody = listEl.querySelector("tbody");
const narrow = window.matchMedia("(max-width: 600px)");
let listOpen = !narrow.matches;
listEl.classList.toggle("collapsed", !listOpen);
listToggle.setAttribute("aria-expanded", String(listOpen)); // drives the arrow too

function setListOpen(open) {
  listOpen = open;
  listEl.classList.toggle("collapsed", !open);
  listToggle.setAttribute("aria-expanded", String(open));
  updateList();
}
listToggle.addEventListener("click", () => setListOpen(!listOpen));
L.DomEvent.disableClickPropagation(listEl);
L.DomEvent.disableScrollPropagation(listEl);

// OSM fee tag: fee=no is free, fee=yes (or a price) is paid; no tag means nobody recorded it.
function costOf(tags) {
  if (tags.fee === "no") return "Free";
  if (tags.fee) return "Paid";
  return null;
}

function cell(row, text, title) {
  const td = el("td", text ?? "?");
  if (text == null) {
    td.className = "unknown";
    td.title = title;
  }
  row.appendChild(td);
}

function updateList() {
  if (!shown || !shown.features.length) {
    listEl.hidden = true;
    return;
  }
  listEl.hidden = false;
  const bounds = map.getBounds();
  const centre = map.getCenter();
  const inView = shown.features
    .map((f) => ({ f, ll: L.latLng(f.properties.center[1], f.properties.center[0]) }))
    .filter(({ ll }) => bounds.contains(ll))
    // A to Z by name. Spots with no name go last, nearest the middle of the map first.
    .sort((a, b) => {
      const an = a.f.properties.tags.name;
      const bn = b.f.properties.tags.name;
      if (an && bn) return an.localeCompare(bn, "en", { sensitivity: "base", numeric: true });
      if (an || bn) return an ? -1 : 1;
      return centre.distanceTo(a.ll) - centre.distanceTo(b.ll);
    });
  const n = inView.length;
  listToggle.textContent = `${n} ${n === 1 ? "place" : "places"} in view`; // the arrow is CSS (.box-head)
  if (!listOpen) return;
  listBody.replaceChildren();
  for (const { f } of inView) {
    const t = f.properties.tags;
    const row = el("tr");
    // The name is a real button so it looks clickable and works from the keyboard.
    // The whole row is clickable too, for a bigger target on phones.
    const nameCell = row.appendChild(el("td"));
    const btn = nameCell.appendChild(el("button", t.name || "Unnamed", { type: "button", class: "name" }));
    if (!t.name) {
      btn.classList.add("unknown");
      btn.title = "No name in OpenStreetMap";
    }
    cell(row, t.capacity || null, "Number of spaces not recorded");
    cell(row, costOf(t), "Cost not recorded");
    const open = () => {
      if (narrow.matches) setListOpen(false);
      const marker = markers.get(f);
      if (!marker) return;
      // Zoom to street level: in the city centre the markers overlap at the opening zoom.
      userMoved = true;
      map.setView(marker.getLatLng(), Math.max(map.getZoom(), 17));
      marker.openPopup();
    };
    row.addEventListener("click", open);
    listBody.appendChild(row);
  }
}
map.on("moveend", updateList);

// ---- Extra info box (config.info) ----
// config.info is HTML written by whoever runs the site, not map data, so it is trusted.
// :info: and :clock: are replaced with small icons.
const ICONS = {
  info: '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7.5" fill="#0b5cad"/><rect x="7" y="7" width="2" height="5" fill="#fff"/><circle cx="8" cy="4.6" r="1.1" fill="#fff"/></svg>',
  clock: '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.8" fill="none" stroke="#0b5cad" stroke-width="1.6"/><path d="M8 4v4.3l2.8 1.7" fill="none" stroke="#0b5cad" stroke-width="1.6" stroke-linecap="round"/></svg>',
};
const withIcons = (html) => html.replace(/:(info|clock):/g, (_, k) => ICONS[k]);
const infoEl = document.getElementById("info");
if (config.info && config.info.summary) {
  infoEl.querySelector("summary").innerHTML = withIcons(config.info.summary);
  document.getElementById("info-body").innerHTML = withIcons(config.info.body || "");
  infoEl.open = !narrow.matches; // folded on phones, like the list
  infoEl.hidden = false;
  L.DomEvent.disableClickPropagation(infoEl);
  L.DomEvent.disableScrollPropagation(infoEl);
}

// ---- Load: saved copy first so the map appears at once, then live data ----
let haveSnapshot = false;
try {
  const res = await fetch("data/parking.geojson", { cache: "no-cache" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const snap = await res.json();
  haveSnapshot = Array.isArray(snap.features) && snap.features.length > 0;
  show(snap, "saved");
} catch {
  statusEl.textContent = "Loading live data...";
}

try {
  const { geojson } = await fetchGeoJSON(config);
  // A zero-result answer never replaces data we already show. It is only used
  // when there was nothing to show, and then it is a genuine "none found".
  if (geojson.features.length > 0 || !haveSnapshot) show(geojson, "live");
} catch (err) {
  console.warn("Live data unavailable:", err.message);
  if (!layer) statusEl.textContent = "Could not load data. Try again later.";
}

// ---- Show my location ----
const msg = el("div", null, { id: "locate-msg" });
document.body.appendChild(msg);
function say(text) {
  msg.textContent = text;
  msg.style.display = "block";
  setTimeout(() => (msg.style.display = "none"), 4000);
}
let dot = null;
let ring = null;
const Locate = L.Control.extend({
  options: { position: "bottomright" },
  onAdd() {
    const bar = L.DomUtil.create("div", "leaflet-bar");
    const a = L.DomUtil.create("a", "locate-btn", bar);
    a.href = "#";
    a.title = "Show my location";
    a.setAttribute("role", "button");
    a.setAttribute("aria-label", "Show my location");
    a.textContent = "◎";
    L.DomEvent.disableClickPropagation(bar);
    L.DomEvent.on(a, "click", (e) => {
      L.DomEvent.preventDefault(e);
      userMoved = true;
      map.locate({ setView: true, maxZoom: 17, enableHighAccuracy: true });
    });
    return bar;
  },
});
new Locate().addTo(map);
map.on("locationfound", (e) => {
  if (dot) dot.remove();
  if (ring) ring.remove();
  ring = L.circle(e.latlng, { radius: e.accuracy, weight: 1, color: "#136aec", fillOpacity: 0.12 }).addTo(map);
  dot = L.circleMarker(e.latlng, { radius: 7, weight: 2, color: "#fff", fillColor: "#136aec", fillOpacity: 1 }).addTo(map);
});
map.on("locationerror", () => say("Could not find your location."));
