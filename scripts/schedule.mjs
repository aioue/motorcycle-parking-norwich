// When the scheduled job should ask for new data. Pure functions, so tests/schedule.test.mjs can
// check them without a network.
//
// The workflow runs once a day. While the spots keep changing it fetches every day; the longer
// they stay the same, the less often it asks: every 2 days, then 4, then once a week. Any change
// takes it back to every day. This keeps load off the public Overpass servers for places that
// rarely change, and a change in OpenStreetMap still reaches the page within a week at most.
// A run started by hand ("Run workflow") always fetches.

export const DAY_MS = 24 * 3600 * 1000;

// Steps of the back-off, counted in days since the spots last changed: from day 2 every 2 days,
// from day 4 every 4, from day 8 every 7. Each step starts on a day that fetches, so the gap
// never grows past the step's interval (counting from the epoch instead let 4 then 7 leave an
// 8-day gap).
const STEPS = [
  { from: 8, every: 7 },
  { from: 4, every: 4 },
  { from: 2, every: 2 },
];

// Whether today's scheduled run should fetch. The only input is the saved file, so no state is
// kept between runs. changedAt is when the spots last changed (data file: changed_at); older
// files without it fall back to osm_timestamp, which is later than the real change, so it errs
// towards fetching more often. changed_at is written by a run, so later runs fall a whole number
// of days after it; rounding absorbs GitHub starting scheduled runs late (often minutes, at
// worst a few hours).
export function shouldFetch(saved, now = Date.now()) {
  const changedAt = Date.parse(saved?.changed_at ?? saved?.osm_timestamp ?? "");
  const days = Math.round((now - changedAt) / DAY_MS);
  const step = Number.isNaN(days) ? undefined : STEPS.find((s) => days >= s.from);
  if (!step) return { fetch: true, interval: 1, days };
  return { fetch: (days - step.from) % step.every === 0, interval: step.every, days };
}
