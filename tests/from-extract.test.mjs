// Checks the pure functions in scripts/from-extract.mjs. Needs no osmium and no network.
// Run with: node tests/from-extract.test.mjs
import assert from "node:assert/strict";
import {
  parseTagFilter,
  osmiumExpression,
  matchesTags,
  pointInPolygon,
  boxCentre,
  convertFeature,
  convertFeatures,
  findBoundary,
  osmiumExpressions,
} from "../scripts/from-extract.mjs";
import { buildQuery, filterKey, toGeoJSON } from "../overpass.js";

let n = 0;
const test = (name, fn) => {
  fn();
  n++;
  console.log("ok - " + name);
};

test("parseTagFilter: one condition", () => {
  assert.deepEqual(parseTagFilter('["amenity"="motorcycle_parking"]'), [
    { key: "amenity", op: "eq", value: "motorcycle_parking" },
  ]);
});
test("parseTagFilter: several kinds of condition", () => {
  assert.deepEqual(parseTagFilter('["amenity"="cafe"] ["outdoor_seating"]["fee"!="yes"][!"access"]'), [
    { key: "amenity", op: "eq", value: "cafe" },
    { key: "outdoor_seating", op: "has" },
    { key: "fee", op: "ne", value: "yes" },
    { key: "access", op: "missing" },
  ]);
});
test("parseTagFilter: refuses what it cannot read", () => {
  assert.throws(() => parseTagFilter('["name"~"^A"]'));
  assert.throws(() => parseTagFilter("amenity=cafe"));
  assert.throws(() => parseTagFilter(""));
});
test("osmiumExpression: first condition that needs a tag", () => {
  assert.equal(osmiumExpression(parseTagFilter('["amenity"="motorcycle_parking"]')), "nwr/amenity=motorcycle_parking");
  assert.equal(osmiumExpression(parseTagFilter('["amenity"]["x"="y"]')), "nwr/amenity");
  assert.equal(osmiumExpression(parseTagFilter('[!"access"]["amenity"="cafe"]')), "nwr/amenity=cafe");
  assert.throws(() => osmiumExpression(parseTagFilter('[!"access"]')));
  assert.throws(() => osmiumExpression(parseTagFilter('["a"="b,c"]')));
});
test("matchesTags", () => {
  const c = parseTagFilter('["amenity"="cafe"]["outdoor_seating"]["fee"!="yes"]');
  assert.equal(matchesTags({ amenity: "cafe", outdoor_seating: "no" }, c), true);
  assert.equal(matchesTags({ amenity: "cafe", outdoor_seating: "no", fee: "yes" }, c), false);
  assert.equal(matchesTags({ amenity: "cafe" }, c), false);
  assert.equal(matchesTags({ amenity: "pub", outdoor_seating: "yes" }, c), false);
});

const square = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
test("pointInPolygon: polygon with a hole", () => {
  const g = { type: "Polygon", coordinates: [square(0, 0, 10, 10), square(4, 4, 6, 6)] };
  assert.equal(pointInPolygon([2, 2], g), true);
  assert.equal(pointInPolygon([5, 5], g), false); // in the hole
  assert.equal(pointInPolygon([11, 5], g), false);
  assert.equal(pointInPolygon([-1, -1], g), false);
});
test("pointInPolygon: MultiPolygon", () => {
  const g = { type: "MultiPolygon", coordinates: [[square(0, 0, 1, 1)], [square(5, 5, 6, 6)]] };
  assert.equal(pointInPolygon([0.5, 0.5], g), true);
  assert.equal(pointInPolygon([5.5, 5.5], g), true);
  assert.equal(pointInPolygon([3, 3], g), false);
});
test("boxCentre", () => {
  assert.deepEqual(boxCentre({ type: "LineString", coordinates: [[0, 0], [2, 4]] }), [1, 2]);
  assert.deepEqual(boxCentre({ type: "Polygon", coordinates: [square(0, 0, 2, 2)] }), [1, 1]);
});

// Hand-made osmium export output ("@type" and "@id" are the attributes).
const boundaryFc = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", properties: { "@type": "way", "@id": 5, boundary: "administrative" }, geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } },
    { type: "Feature", properties: { "@type": "relation", "@id": 172506, boundary: "administrative" }, geometry: { type: "Polygon", coordinates: [square(0, 0, 10, 10)] } },
  ],
};
const tag = { amenity: "motorcycle_parking" };
const MOTO_FILTER = { kind: "motorcycle_parking", conditions: parseTagFilter('["amenity"="motorcycle_parking"]') };
const hits = [
  { type: "Feature", properties: { "@type": "node", "@id": 20, ...tag, capacity: "6" }, geometry: { type: "Point", coordinates: [1, 2] } },
  { type: "Feature", properties: { "@type": "node", "@id": 10, ...tag }, geometry: { type: "Point", coordinates: [3, 3] } },
  { type: "Feature", properties: { "@type": "node", "@id": 11, ...tag }, geometry: { type: "Point", coordinates: [50, 50] } }, // outside
  { type: "Feature", properties: { "@type": "node", "@id": 12, amenity: "bench" }, geometry: { type: "Point", coordinates: [2, 2] } }, // tag of a way node
  { type: "Feature", properties: { "@type": "way", "@id": 30, ...tag }, geometry: { type: "LineString", coordinates: [[1, 1], [3, 1]] } },
  { type: "Feature", properties: { "@type": "way", "@id": 31, ...tag }, geometry: { type: "LineString", coordinates: square(2, 2, 4, 4) } }, // same way as the polygon below
  { type: "Feature", properties: { "@type": "way", "@id": 31, ...tag }, geometry: { type: "Polygon", coordinates: [square(2, 2, 4, 4)] } },
  { type: "Feature", properties: { "@type": "relation", "@id": 40, ...tag }, geometry: { type: "MultiPolygon", coordinates: [[square(6, 6, 8, 8)]] } },
];
test("findBoundary", () => {
  assert.equal(findBoundary(boundaryFc, 172506).type, "Polygon");
  assert.throws(() => findBoundary(boundaryFc, 1));
});
test("convertFeature: an osmium MultiPolygon area (one closed way) becomes a Polygon", () => {
  const ring = [[1.2922, 52.6281], [1.2924, 52.6281], [1.2924, 52.6283], [1.2922, 52.6283], [1.2922, 52.6281]];
  const out = convertFeature({
    type: "Feature",
    properties: { "@type": "way", "@id": 1563557728, amenity: "motorcycle_parking", name: "St Peters Street" },
    geometry: { type: "MultiPolygon", coordinates: [[ring]] },
  });
  assert.ok(out, "area was dropped");
  assert.equal(out.geometry.type, "Polygon");
  assert.deepEqual(out.geometry.coordinates, [ring]);
  assert.equal(out.properties.osm_type, "way");
  assert.equal(out.properties.osm_id, 1563557728);
});

test("convertFeature: same shape as overpass.js", () => {
  assert.deepEqual(convertFeature(hits[0]), {
    type: "Feature",
    properties: { osm_type: "node", osm_id: 20, tags: { ...tag, capacity: "6" }, center: [1, 2] },
    geometry: { type: "Point", coordinates: [1, 2] },
  });
  const rel = convertFeature(hits[7]);
  assert.deepEqual(rel.properties.center, [7, 7]);
  assert.deepEqual(rel.geometry, { type: "Point", coordinates: [7, 7] });
  const way = convertFeature(hits[6]);
  assert.equal(way.geometry.type, "Polygon");
  assert.equal(way.geometry.coordinates.length, 1);
  assert.deepEqual(way.properties.center, [3, 3]);
});
test("convertFeatures: filters, drops duplicates, sorts", () => {
  const out = convertFeatures(hits, findBoundary(boundaryFc, 172506), [MOTO_FILTER]);
  assert.deepEqual(
    out.map((f) => `${f.properties.osm_type}/${f.properties.osm_id}/${f.geometry.type}`),
    ["node/10/Point", "node/20/Point", "way/30/LineString", "way/31/Polygon", "relation/40/Point"],
  );
});

// ---- Several filters (tagFilter plus carParkFilter) ----
const CAR_PARK = '["amenity"="parking"]["motorcycle"="yes"]';
const config2 = { relationId: 172506, tagFilter: '["amenity"="motorcycle_parking"]', carParkFilter: CAR_PARK };
const filters2 = [
  MOTO_FILTER,
  { kind: "car_park", conditions: parseTagFilter(CAR_PARK) },
];
const mixed = [
  ...hits,
  { type: "Feature", properties: { "@type": "way", "@id": 50, amenity: "parking", motorcycle: "yes", "charge:motorcycle": "0 GBP" }, geometry: { type: "MultiPolygon", coordinates: [[square(5, 1, 6, 2)]] } },
  { type: "Feature", properties: { "@type": "way", "@id": 51, amenity: "parking" }, geometry: { type: "MultiPolygon", coordinates: [[square(5, 3, 6, 4)]] } }, // no motorcycle=yes
  { type: "Feature", properties: { "@type": "way", "@id": 52, amenity: "parking", motorcycle: "yes" }, geometry: { type: "MultiPolygon", coordinates: [[square(60, 60, 61, 61)]] } }, // outside
  { type: "Feature", properties: { "@type": "node", "@id": 53, amenity: "motorcycle_parking", motorcycle: "yes" }, geometry: { type: "Point", coordinates: [2, 3] } }, // matches both: moto wins
];
test("osmiumExpressions: one per filter, no repeats", () => {
  assert.deepEqual(osmiumExpressions(filters2), ["nwr/amenity=motorcycle_parking", "nwr/amenity=parking"]);
  assert.deepEqual(osmiumExpressions([MOTO_FILTER, MOTO_FILTER]), ["nwr/amenity=motorcycle_parking"]);
});
test("convertFeatures: keeps a feature matching ANY filter and sets kind", () => {
  const out = convertFeatures(mixed, findBoundary(boundaryFc, 172506), filters2);
  const ids = out.map((f) => `${f.properties.osm_type}/${f.properties.osm_id}/${f.properties.kind}`);
  assert.ok(ids.includes("way/50/car_park"));
  assert.ok(ids.includes("node/53/motorcycle_parking"));
  assert.ok(ids.includes("node/10/motorcycle_parking"));
  assert.ok(!ids.some((i) => i.startsWith("way/51/") || i.startsWith("way/52/")));
  assert.equal(out.length, 7); // the 5 motorcycle spots, the car park and the both-tags node
  // With only the motorcycle filter the car park is not kept.
  const only = convertFeatures(mixed, findBoundary(boundaryFc, 172506), [MOTO_FILTER]);
  assert.ok(!only.some((f) => f.properties.osm_id === 50));
});
test("buildQuery: one filter is the plain query, two make a union", () => {
  const one = buildQuery({ relationId: 172506, tagFilter: '["amenity"="motorcycle_parking"]' });
  assert.match(one, /^nwr\["amenity"="motorcycle_parking"\]\(area\.searchArea\);$/m);
  assert.ok(!one.includes("(\n"));
  const two = buildQuery(config2);
  assert.ok(two.includes(`(\n  nwr["amenity"="motorcycle_parking"](area.searchArea);\n  nwr${CAR_PARK}(area.searchArea);\n);\nout geom;`));
});
test("filterKey: unchanged without carParkFilter, different with it", () => {
  assert.equal(filterKey({ tagFilter: '["a"="b"]' }), '["a"="b"]');
  assert.notEqual(filterKey(config2), filterKey({ ...config2, carParkFilter: undefined }));
  assert.notEqual(filterKey(config2), filterKey({ ...config2, carParkFilter: '["amenity"="parking"]' }));
  assert.equal(filterKey(config2), filterKey({ ...config2 }));
});
test("toGeoJSON: kind from the filters; closed way car park gets a bounds centre", () => {
  const json = {
    elements: [
      { type: "node", id: 1, lat: 52.6, lon: 1.3, tags: { amenity: "motorcycle_parking" } },
      {
        type: "way", id: 2, tags: { amenity: "parking", motorcycle: "yes" },
        bounds: { minlat: 52.0, maxlat: 52.2, minlon: 1.0, maxlon: 1.2 },
        geometry: [{ lat: 52.0, lon: 1.0 }, { lat: 52.0, lon: 1.2 }, { lat: 52.2, lon: 1.2 }, { lat: 52.0, lon: 1.0 }],
      },
    ],
  };
  const g = toGeoJSON(json, config2);
  assert.deepEqual(g.features.map((f) => f.properties.kind), ["motorcycle_parking", "car_park"]);
  assert.equal(g.features[1].geometry.type, "Polygon");
  assert.ok(Math.abs(g.features[1].properties.center[0] - 1.1) < 1e-9);
  assert.equal(toGeoJSON(json).features[1].properties.kind, "motorcycle_parking"); // no config: default
});

test("toGeoJSON: a filter parseTagFilter cannot read (regex) does not throw", () => {
  const json = { elements: [{ type: "node", id: 1, lat: 52.6, lon: 1.3, tags: { amenity: "motorcycle_parking", name: "x" } }] };
  const g = toGeoJSON(json, { tagFilter: '["name"~"x"]', carParkFilter: null });
  assert.equal(g.features.length, 1);
  assert.equal(g.features[0].properties.kind, "motorcycle_parking");
});

console.log(`${n} tests passed`);
