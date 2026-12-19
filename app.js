import config from "./config.js";

const L = window.L; // Leaflet, loaded by a plain script tag from vendor/leaflet/

document.title = config.title;
document.getElementById("title").textContent = config.title;
// The About link goes to this copy's own repository: config.repoUrl if set, otherwise the
// repo_url the data job saved (scripts/fetch-data.mjs). Hidden until one is known.
const aboutLink = document.getElementById("about-link");
function setAbout(url) {
  aboutLink.hidden = !url;
  if (url) aboutLink.href = url + "#readme";
}
setAbout(config.repoUrl);
const statusEl = document.getElementById("status");

const map = L.map("map", { zoomControl: false }).setView(config.fallbackCenter, config.fallbackZoom);
// Zoom buttons sit bottom right so the title card has the top left to itself.
L.control.zoom({ position: "bottomright" }).addTo(map);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);

// ---- Features ----
let shown = null; // the FeatureCollection on the map, for the list
let markers = new Map(); // feature -> its marker, so a list row can open the popup
let userMoved = false; // once the person pans or zooms, loading data must not move the map
for (const ev of ["mousedown", "touchstart", "wheel", "keydown"]) {
  map.getContainer().addEventListener(ev, () => (userMoved = true), { passive: true });
}

function el(tag, text, attrs = {}) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text; // textContent: tag values are user-supplied
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

// Features saved before "kind" existed are motorcycle parking.
const isCarPark = (f) => f.properties.kind === "car_park";

// charge:motorcycle is what a motorcycle pays, which can differ from fee (what cars pay).
// Zero in any form ("0", "0 GBP", "0.00 GBP", "0 GBP/hour") and the words free/no/none
// are free; any other value (including several values, "0;1 GBP") is a charge.
function motorcycleCharge(tags) {
  const c = tags["charge:motorcycle"];
  if (c == null || String(c).trim() === "") return null;
  const zero = /^\s*(?:free|no|none|0+(?:[.,]0+)?(?:\s*[A-Za-z]{3})?(?:\s*(?:\/|per)\s*[\w ]+)?)\s*$/i;
  return zero.test(c) ? "free" : "paid";
}

// What a motorcycle pays, as {text, known}. known is false where nobody recorded it, so the popup
// shows that muted instead of bold.
function costLine(t, carPark) {
  const moto = motorcycleCharge(t);
  if (moto === "free") return { text: carPark && t.fee === "yes" ? "Free for motorcycles (cars pay)" : "Free for motorcycles", known: true };
  if (moto === "paid") return { text: `Motorcycles pay: ${t["charge:motorcycle"]}`, known: true };
  // A car park's fee tag is about cars, so it says nothing about what motorcycles pay.
  if (carPark) return { text: t.fee === "yes" ? "Cars pay; cost for motorcycles not recorded" : "Cost for motorcycles: not recorded", known: false };
  if (t.fee === "no") return { text: "Free", known: true };
  if (t.fee === "yes") return { text: "Fee: yes" + (t.charge ? ` (${t.charge})` : ""), known: true };
  if (t.fee) return { text: `Fee: ${t.fee}`, known: true };
  // Same as the list's "?": say it is unknown rather than leave the rider guessing.
  return { text: "Cost not recorded", known: false };
}

const sentence = (v) => {
  const s = String(v).replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const ACCESS = { customers: "Customers only", private: "Private", no: "No public access" };

// The short facts that go on one line, joined with " \u00b7 ". Car capacity is left out: it counts
// cars, not motorcycle spaces.
function detailParts(t, carPark) {
  const parts = [];
  if (t.covered === "yes" || (!t.covered && t.shelter === "yes")) parts.push("Covered");
  if (t.motorcycle_parking) parts.push(t.motorcycle_parking === "wall_loops" ? "Wall loops" : sentence(t.motorcycle_parking));
  if (t.access && t.access !== "yes") parts.push(ACCESS[t.access] || sentence(t.access));
  if (!carPark && t.capacity) parts.push(`${t.capacity} ${t.capacity === "1" ? "space" : "spaces"}`);
  return parts;
}

// Opening hours are shown as written: OSM syntax such as "Mo-Fr 08:00-18:00" is readable enough
// and a parser would be more code than this page needs.
const hoursText = (t) => (t.opening_hours ? "Open " + t.opening_hours : null);

// The phone's own maps app should open. Apple devices: Apple Maps (iPadOS reports a Mac user
// agent, so every Mac gets it too). Elsewhere the Google Maps link opens the app on Android and
// the website on desktop.
function directionsUrl(lat, lon) {
  const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) || /^(Mac|iP)/.test(navigator.platform || "");
  const to = `${lat.toFixed(6)},${lon.toFixed(6)}`;
  return apple ? `https://maps.apple.com/?daddr=${to}` : `https://www.google.com/maps/dir/?api=1&destination=${to}`;
}

function popupFor(feature) {
  const p = feature.properties;
  const t = p.tags || {};
  const carPark = isCarPark(feature);
  const box = el("div");
  box.appendChild(el("h2", t.name || (carPark ? "Car park" : "Motorcycle parking")));
  const line = (text, cls) => box.appendChild(el("p", text, cls ? { class: cls } : {}));
  if (carPark) line("Car park", "sub");
  // Cost first: it is what a rider decides on. Bold when known, muted when nobody recorded it.
  const cost = costLine(t, carPark);
  line(cost.text, cost.known ? "cost" : "cost unknown");
  const details = detailParts(t, carPark);
  const hours = hoursText(t);
  if (details.length) line(details.join(" \u00b7 "));
  if (hours) line(hours);
  // Car park notes are mostly the car tariff ("Daytime charges 05:00-18:30, ..."). Where
  // motorcycles park free that is noise, so a note about charges shows only when they may pay.
  const moto = motorcycleCharge(t);
  const freeForBikes = moto === "free" || (!moto && !carPark && t.fee === "no");
  const aboutCharges = /\b(charges?|fees?|tariffs?|pay|paid|payment|tickets?)\b/i;
  if (t.note && !(freeForBikes && aboutCharges.test(t.note))) line(t.note, "text");
  if (t.description) line(t.description, "text");
  const [lon, lat] = p.center;
  const actions = box.appendChild(el("div", null, { class: "actions" }));
  const link = (text, href, cls) => {
    actions.appendChild(el("a", text, { href, target: "_blank", rel: "noopener", class: cls }));
  };
  link("Directions", directionsUrl(lat, lon), "directions");
  link("Fix on OpenStreetMap", `https://www.openstreetmap.org/edit?${p.osm_type}=${p.osm_id}`, "fix");
  return box;
}

function buildLayer(geojson) {
  const group = L.featureGroup();
  markers = new Map();
  for (const f of geojson.features) {
    const [lon, lat] = f.properties.center;
    const popup = () => popupFor(f);
    if (f.geometry.type !== "Point") {
      L.geoJSON(f, { style: { color: isCarPark(f) ? "#b4540a" : "#0b3d91", weight: 3, fillOpacity: 0.2 } })
        .bindPopup(popup)
        .addTo(group);
    }
    // Motorcycle parking: round, shows the number of spaces. Car park: rounded square with a P,
    // because its capacity counts cars, not motorcycles.
    const carPark = isCarPark(f);
    const label = carPark ? "P" : f.properties.tags.capacity || "P";
    const icon = L.divIcon({
      className: "",
      html: `<div class="pin${carPark ? " car-park" : ""}">${String(label).replace(/[^0-9A-Za-z]/g, "").slice(0, 3) || "P"}</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -15],
    });
    const marker = L.marker([lat, lon], { icon, title: f.properties.tags.name || (carPark ? "Car park" : "Motorcycle parking") })
      .bindPopup(popup)
      .addTo(group);
    markers.set(f, marker);
  }
  return group;
}

function show(geojson) {
  const layer = buildLayer(geojson).addTo(map);
  shown = geojson;
  if (geojson.features.length && !userMoved) {
    map.fitBounds(layer.getBounds(), { padding: [50, 50], maxZoom: 17 });
  }
  const n = geojson.features.length;
  const places = `${n} ${n === 1 ? "place" : "places"}`;
  const d = geojson.osm_timestamp ? new Date(geojson.osm_timestamp) : null;
  const when = d && !isNaN(d) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "unknown date";
  statusEl.textContent = `${places} · OpenStreetMap data from ${when}`;
  updateList();
}

// ---- List of the spots in view ----
// Sits under the title card, in the #panel column. Open by default on desktop; on phones and tablets it
// starts folded so it does not hide the map, and folds again after a row is tapped. A touch screen counts
// as mobile whatever its width, because a phone held sideways is wider than 600px.
const listEl = document.getElementById("list");
const listToggle = document.getElementById("list-toggle");
const listBody = listEl.querySelector("tbody");
const narrow = window.matchMedia("(max-width: 600px), (pointer: coarse)");
let listOpen = !narrow.matches;
listEl.classList.toggle("collapsed", !listOpen);
listToggle.setAttribute("aria-expanded", String(listOpen)); // drives the arrow too

function setListOpen(open) {
  listOpen = open;
  listEl.classList.toggle("collapsed", !open);
  listToggle.setAttribute("aria-expanded", String(open));
  updateList();
}
document.getElementById("legend").hidden = !config.carParkFilter;
// Same words as scripts/apply-config.mjs writes into index.html, set here too so an edit to
// config.js shows before the next workflow run.
if (config.labels) {
  document.getElementById("legend-main").textContent = config.labels.main;
  document.getElementById("legend-shared").textContent = config.labels.shared;
  document.getElementById("map").setAttribute("aria-label", "Map of " + config.labels.main.toLowerCase());
}
listToggle.addEventListener("click", () => setListOpen(!listOpen));
L.DomEvent.disableClickPropagation(listEl);
L.DomEvent.disableScrollPropagation(listEl);

// charge:motorcycle first (zero is free, anything else is paid), then the OSM fee tag:
// fee=no is free, fee=yes (or a price) is paid; no tag means nobody recorded it.
// In a car park, fee is what cars pay: without charge:motorcycle the motorcycle cost is unknown.
function costOf(tags, carPark) {
  const moto = motorcycleCharge(tags);
  if (moto) return moto === "free" ? "Free" : "Paid";
  if (carPark) return null;
  if (tags.fee === "no") return "Free";
  if (tags.fee) return "Paid";
  return null;
}

// Tabler Icons "motorbike" (outline, MIT licence, https://tabler.io/icons). A fixed string, not map data.
const MOTORBIKE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 16a3 3 0 1 0 6 0a3 3 0 1 0 -6 0"/><path d="M16 16a3 3 0 1 0 6 0a3 3 0 1 0 -6 0"/><path d="M7.5 14h5l4 -4h-10.5m1.5 4l4 -4"/><path d="M13 6h2l1.5 3l2 4"/></svg>';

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
    // Motorcycle icon after the name of places made for motorcycles. Only when car parks are
    // shown too: without them every row would carry it and it would say nothing.
    if (config.carParkFilter && !isCarPark(f)) {
      // Inside the button so it flows after the last word of a long name instead of taking a
      // line of its own.
      btn.appendChild(el("span", null, { class: "moto", title: "Motorcycle parking", role: "img", "aria-label": "Motorcycle parking" })).innerHTML = MOTORBIKE_ICON;
    }
    if (isCarPark(f)) {
      // The car capacity must not read as motorcycle spaces.
      row.appendChild(el("td", "shared", { class: "shared", title: "Shared with cars" }));
    } else {
      cell(row, t.capacity || null, "Number of spaces not recorded");
    }
    cell(row, costOf(t, isCarPark(f)), isCarPark(f) ? "Cost for motorcycles not recorded" : "Cost not recorded");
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
// forRelationId (when set) ties the box to one place, so a copy for another place does not
// show Norwich's council rules before someone rewrites them.
const infoForHere = config.info && (config.info.forRelationId == null || config.info.forRelationId === config.relationId);
if (infoForHere && config.info.summary) {
  infoEl.querySelector("summary").innerHTML = withIcons(config.info.summary);
  document.getElementById("info-body").innerHTML = withIcons(config.info.body || "");
  infoEl.open = !narrow.matches; // folded on mobile, like the list
  infoEl.hidden = false;
  L.DomEvent.disableClickPropagation(infoEl);
  L.DomEvent.disableScrollPropagation(infoEl);
}

// ---- Load the saved copy ----
// The page sends no map query of its own: the people who run the public map-data servers
// ask websites not to send one on every page view. A GitHub job keeps this file fresh (see
// .github/workflows/refresh-data.yml).
try {
  const res = await fetch("data/parking.geojson", { cache: "no-cache" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const snap = await res.json();
  if (!Array.isArray(snap.features)) throw new Error("no features list");
  if (!config.repoUrl) setAbout(snap.repo_url);
  show(snap);
} catch (err) {
  console.warn("Could not load data/parking.geojson:", err.message);
  statusEl.textContent = "Could not load data. Try again later.";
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
