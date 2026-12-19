// Checks scripts/schedule.mjs. Needs no network.
// Run with: node tests/schedule.test.mjs
import assert from "node:assert/strict";
import { DAY_MS, shouldFetch } from "../scripts/schedule.mjs";

let n = 0;
const test = (name, fn) => {
  fn();
  n++;
  console.log("ok - " + name);
};

test("shouldFetch: no saved file, or no dates, fetches", () => {
  assert.equal(shouldFetch(null).fetch, true);
  assert.equal(shouldFetch({}).fetch, true);
});
test("shouldFetch: uses changed_at, else osm_timestamp", () => {
  const now = Date.UTC(2026, 11, 19, 4, 17);
  const tenDaysAgo = new Date(now - 10 * DAY_MS).toISOString();
  const oneDayAgo = new Date(now - DAY_MS).toISOString();
  assert.equal(shouldFetch({ changed_at: tenDaysAgo, osm_timestamp: oneDayAgo }, now).interval, 7);
  assert.equal(shouldFetch({ osm_timestamp: tenDaysAgo }, now).interval, 7);
  assert.equal(shouldFetch({ changed_at: oneDayAgo }, now).interval, 1);
});
test("shouldFetch: interval doubles with time unchanged, capped at a week", () => {
  const c = Date.UTC(2026, 0, 1, 4, 17);
  const at = (d) => shouldFetch({ changed_at: new Date(c).toISOString() }, c + d * DAY_MS).interval;
  assert.deepEqual([0, 1, 2, 3, 4, 7, 8, 100].map(at), [1, 1, 2, 2, 4, 4, 7, 7]);
});
test("shouldFetch: unknown or future dates mean daily", () => {
  assert.equal(shouldFetch({ changed_at: "not a date" }).fetch, true);
  assert.equal(shouldFetch({ changed_at: new Date(Date.now() + 5 * DAY_MS).toISOString() }).fetch, true);
});

// One scheduled run a day for 200 days after a change, each started up to `jitterH` hours late,
// as GitHub does. Returns the days that fetched and the longest gap between them.
function simulate(jitterH, seed = 1) {
  const changed = Date.UTC(2026, 0, 1, 4, 17);
  const saved = { changed_at: new Date(changed).toISOString() };
  let rnd = seed, last = 0, longest = 0;
  const days = [];
  for (let d = 1; d <= 200; d++) {
    rnd = (rnd * 48271) % 2147483647;
    const now = changed + d * DAY_MS + (rnd / 2147483647) * jitterH * 3600 * 1000;
    if (shouldFetch(saved, now).fetch) {
      longest = Math.max(longest, d - last);
      last = d;
      days.push(d);
    }
  }
  return { days, longest };
}
test("shouldFetch: fetch days follow the steps", () => {
  assert.deepEqual(simulate(0).days.slice(0, 7), [1, 2, 4, 8, 15, 22, 29]);
});
test("shouldFetch: never more than 7 days between fetches, even with late runs", () => {
  for (const jitter of [0, 0.5, 3, 11]) {
    for (let seed = 1; seed <= 20; seed++) {
      const { longest } = simulate(jitter, seed);
      assert.ok(longest <= 7, `jitter ${jitter} h, seed ${seed}: longest gap ${longest}`);
    }
  }
});

console.log(`${n} tests passed`);
