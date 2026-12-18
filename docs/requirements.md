# Requirements

Requirements for qa-radar-mcp itself. The radar's own requirements (`REQ-SCORE-…`, `REQ-MOB-…`)
live in [flaky-test-radar/specs](https://github.com/KhushKelowna/flaky-test-radar/tree/main/specs).
Test names reference these IDs.

## Radar client (`REQ-API`)

- **REQ-API-001:** The server reads the radar's base URL from `RADAR_URL`, defaulting to
  `https://flaky-test-radar.vercel.app`. The URL must be `http` or `https`; a trailing slash is
  allowed. Anything else stops the server at start-up with a clear message.
- **REQ-API-002:** The server only calls the radar's public read API (`GET /api/projects`,
  `GET /api/projects/<slug>/tests`, `GET /api/tests/<id>`, REQ-MOB-005 to 007). It never uploads.
- **REQ-API-003:** Every radar response is validated before use. A response that does not match
  the expected shape becomes a tool error that names the endpoint, never a crash.
- **REQ-API-004:** A request that takes longer than `RADAR_TIMEOUT_MS` (default 10000) fails
  with a tool error that says it timed out.
- **REQ-API-005:** A 404 from the radar becomes a tool error that names what was not found and
  which tool lists the valid values.
- **REQ-API-006:** Path parameters are encoded, so a value can never change which endpoint is called.

## Tools (`REQ-TOOL`)

- **REQ-TOOL-001:** `list_projects` returns every project's slug and name, sorted by name.
- **REQ-TOOL-002:** `list_flaky_tests` takes a project slug and optional `branch`, `label`
  (`Flaky`, `Watch` or `Stable`) and `limit` (1 to 100, default 10). It returns tests flakiest
  first, in the radar's order. Tests with no score ("Not enough data") are left out unless
  `includeUnscored` is true, because they have no score to rank by (REQ-DASH-009).
  When tests are left out for having no score, the answer says how many and how to list them.
- **REQ-TOOL-003:** Scores are shown as a whole percentage with the radar's label, using the
  radar's rounding (REQ-SCORE-007, REQ-SCORE-008). A null score is shown as "Not enough data".
- **REQ-TOOL-004:** `get_test_history` takes a test ID and returns the score, label and counts,
  the latest failure (message, commit, run link), and the recent results oldest first as a strip
  of `P` (passed), `F` (failed) and `S` (skipped).
- **REQ-TOOL-005:** `get_test_history` also lists the commits in those results that have both a
  pass and a fail, newest first, because those are the runs worth reading when debugging a flake
  (REQ-SCORE-004).
- **REQ-TOOL-006:** Every tool is marked read-only (`readOnlyHint`) and open-world
  (`openWorldHint`).
- **REQ-TOOL-007:** Every tool returns a short text summary for the model and
  `structuredContent` that matches its declared `outputSchema`.
- **REQ-TOOL-008:** Tool input is validated. A project slug is lowercase letters, digits and
  hyphens. A test ID is letters, digits, `_` and `-`, at most 64 characters.

## CI (`REQ-CI`)

- **REQ-CI-001:** CI runs lint, type check, unit and contract tests, and the build on every pull
  request and on `main`.
- **REQ-CI-002:** A test starts the built server as a child process over stdio, as Claude Code
  would, and calls a tool against a local fake radar.
