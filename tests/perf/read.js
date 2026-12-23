// k6 scenario "read": 10 VUs x 30 s reading a public project holding >= 50 versioned runs and >= 100 bugs:
// stats, runs, flaky (Tahap 2); bugs, compare (default pair and summary-only), versions (Tahap 3); manual cases, manual run
// detail, manual run cases and versions with a Manual column (Tahap 4); the public crowdtesting directory, a cycle, its
// known issues and the global leaderboard (Tahap 5); the desktop feed and summary with a desktop token (Tahap 6).
//   k6 run /scripts/read.js -e BASE_URL=http://web:8080
// Needs tests/perf/.state/state.json (see setup.mjs: also holds manualRunNumber, crowdCycleIds and the desktop tokens). The read project is
// public, so only the desktop requests send credentials.
import http from "k6/http";
import { check } from "k6";

const state = JSON.parse(open(__ENV.STATE_FILE || "./.state/state.json"));
const BASE_URL = __ENV.BASE_URL || "http://localhost:8080";

export const options = {
  scenarios: {
    read: { executor: "constant-vus", vus: 10, duration: "30s" },
  },
  thresholds: {
    "http_req_duration{scenario:read}": ["p(95)<300"],
    // Fail closed: a tag-filtered threshold with no samples (e.g. scenario overridden by CLI flags) would pass vacuously.
    "http_reqs{scenario:read}": ["count>0"],
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
  },
};

// `ok` inspects the parsed body so an empty or malformed answer fails the run, not only a non-200 status: the seeded
// project must really have >= 50 versions, a full first page of bugs and a default comparison with a baseline, and (Tahap 4)
// >= 200 manual cases, a 200-case manual run that is partly executed, and a version row with its Manual column filled.
const ENDPOINTS = [
  { name: "stats", path: "stats" },
  { name: "runs", path: "runs" },
  { name: "flaky", path: "flaky" },
  { name: "bugs", path: "bugs", ok: (body) => body.bugs.length === 25 && body.nextCursor !== null },
  { name: "compare", path: "compare", ok: (body) => body.base !== null && body.target !== null && body.groups !== undefined },
  // The dashboard card and the run page panel use the summary-only mode (no groups, no message/bug queries).
  { name: "compare summary", path: "compare?groups=none", ok: (body) => body.base !== null && body.target !== null },
  { name: "versions", path: "versions", ok: (body) => body.length >= 50 && body.some((row) => row.manual !== null) },
  { name: "cases", path: "cases", ok: (body) => body.items.length === 50 && body.nextCursor !== null && body.coverage.active >= 200 },
  {
    name: "manual run",
    path: `manual-runs/${state.manualRunNumber}`,
    ok: (body) => body.total === 200 && body.counts.untested > 0 && body.counts.untested < body.total,
  },
  {
    name: "manual run cases",
    path: `manual-runs/${state.manualRunNumber}/cases`,
    ok: (body) => body.items.length === 100 && body.nextCursor !== null,
  },
];

// Tahap 5: >= 20 open cycles (a full directory page of 20 with a next page), about 40 accepted reports per cycle, and a
// full global leaderboard (50 entries) from >= 200 testers.
const CROWD_CYCLE = state.crowdCycleIds[0];
const CROWD_ENDPOINTS = [
  { name: "crowd directory", path: "cycles", ok: (body) => body.items.length === 20 && body.nextCursor !== null },
  { name: "crowd cycle", path: `cycles/${CROWD_CYCLE}`, ok: (body) => body.status === "open" && body.stats.accepted >= 30 },
  { name: "crowd known issues", path: `cycles/${CROWD_CYCLE}/known-issues`, ok: (body) => body.items.length >= 30 },
  { name: "crowd leaderboard", path: "leaderboard", ok: (body) => body.entries.length === 50 && body.entries[0].points > 0 },
];

const REQUESTS = [
  ...ENDPOINTS.map((e) => ({ ...e, url: `${BASE_URL}/api/v1/projects/${state.readSlug}/${e.path}` })),
  ...CROWD_ENDPOINTS.map((e) => ({ ...e, url: `${BASE_URL}/api/v1/crowd/${e.path}` })),
];

// Tahap 6: what every connected desktop app polls. Tokens rotate over the VUs and iterations; the cursor predates the seeded
// runs, so the feed really has to read events.
const DESKTOP_REQUESTS = [
  {
    name: "desktop feed",
    url: `${BASE_URL}/api/v1/desktop/feed?cursor=${encodeURIComponent(state.desktopCursor)}`,
    ok: (body) => Array.isArray(body.events) && body.events.length > 0 && body.nextCursor.length > 0,
  },
  { name: "desktop summary", url: `${BASE_URL}/api/v1/desktop/summary`, ok: (body) => body.projects.length >= 1 },
];

export default function () {
  const token = state.desktopTokens[(__VU + __ITER) % state.desktopTokens.length];
  const requests = [...REQUESTS, ...DESKTOP_REQUESTS.map((e) => ({ ...e, headers: { authorization: `Bearer ${token}` } }))];
  for (const { name, url, ok, headers = {} } of requests) {
    const res = http.get(url, { headers, tags: { name: `GET ${name}` } });
    check(res, { [`${name} returns 200`]: (r) => r.status === 200 });
    if (ok) {
      check(res, {
        [`${name} returns the seeded data`]: (r) => {
          try {
            return ok(r.json());
          } catch {
            return false;
          }
        },
      });
    }
  }
}
