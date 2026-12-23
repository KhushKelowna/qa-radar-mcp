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

## Duplicate bug search (`REQ-DUP`)

- **REQ-DUP-001:** `find_similar_issues` takes the text of a new bug (title and any details,
  3 to 5000 characters) and optional `repo` (`owner/name`), `state` (`open`, `closed` or `all`,
  default `all`) and `limit` (1 to 20, default 5). It returns existing bugs ranked by similarity.
- **REQ-DUP-002:** Ranking runs locally with no API calls and no model: TF-IDF weighted cosine
  similarity over each bug's title and body. Text is lowercased and split into words, which lose
  common suffixes (`-ing`, `-ed`, `-es`, `-s`) so word forms match, and shared terms are shown as written; digits are
  replaced with `0` so `5000ms` and `3000ms` match; common English words are dropped; pairs of
  adjacent words count as extra terms; title terms count twice.
- **REQ-DUP-003:** A match scoring 0.3 or more is a "likely duplicate" and 0.15 to 0.3 is
  "related". Lower scores are left out. When nothing scores 0.15, the answer says no similar bug
  was found and how many bugs were searched. The thresholds are calibrated on the evaluation set
  (REQ-DUP-010) and change only with it.
- **REQ-DUP-004:** Each match shows the bug's number, title, state, link, score as a whole
  percentage, verdict and up to 5 shared terms that contributed most, so a person can see why it matched.
- **REQ-DUP-005:** Bugs come from the GitHub repositories in `BUG_REPOS` (comma-separated
  `owner/name`), or from the JSON file in `BUG_FILE`, or both. With neither set, the server uses
  its bundled synthetic demo bugs (`data/demo-bugs.json`). A `repo` argument searches only that
  repository.
- **REQ-DUP-006:** GitHub issues are read with the public REST API (`GET /repos/{owner}/{repo}/issues`,
  most recently updated first, at most 300 per repository). Pull requests are left out.
  `GITHUB_TOKEN` is optional and raises GitHub's rate limit. Responses are validated, and a rate
  limit answer becomes a tool error that suggests setting `GITHUB_TOKEN`.
- **REQ-DUP-007:** Issues read from a repository are cached for 5 minutes, so a conversation does
  not use up the rate limit.
- **REQ-DUP-008:** The server never creates, edits or comments on issues.
- **REQ-DUP-010:** A labelled evaluation set (`data/demo-eval.json`) of new-bug texts, each with
  the demo bug it duplicates or none, runs in CI against the demo bugs. Every duplicate must rank
  first and score at least "related", at least 80% of them must be "likely duplicate", and no text
  without a duplicate may get a "likely duplicate".
- **REQ-DUP-009:** A `BUG_FILE` or demo file that is missing or invalid stops the server at
  start-up with a clear message.

## Bug report drafts (`REQ-BUG`)

- **REQ-BUG-001:** `draft_bug_report` takes a test ID and returns a Markdown bug report for the
  flaky test: a title with the test and its score, a summary, the evidence (up to 5 commits that
  both passed and failed, newest first, with branch), the latest failure message and run link, and
  suggested labels (`flaky-test` and the suite's first path segment, for example `web`).
- **REQ-BUG-005:** A test with no commit that both passed and failed is not reported as flaky: the
  title says "Not confirmed flaky", the summary says no such commit was found, and the `flaky-test`
  label is left out.
- **REQ-BUG-002:** The draft ends with possible duplicates: it runs the same search as
  `find_similar_issues` on the draft's title and failure message. If that search fails, the draft
  is still returned with a note saying why.
- **REQ-BUG-003:** The failure message is quoted in a fenced code block, cut to 1000 characters,
  with backtick runs shortened so it cannot close the block.
- **REQ-BUG-004:** The tool only drafts. Filing the bug is left to the person (REQ-DUP-008).

## Claude Code setup (`REQ-CC`)

- **REQ-CC-001:** `.mcp.json` registers the server as `qa-radar` for anyone who opens the repo in
  Claude Code. It runs the built server (`node dist/index.js`) over stdio. A test starts exactly
  the configured command and lists its tools.
- **REQ-CC-002:** `.claude/settings.json` allows the server's tools without a prompt, by name. It
  only lists read-only tools, and a test checks every listed tool exists and is read-only.
- **REQ-CC-003:** The skill `.claude/skills/triage-flaky-test/SKILL.md` tells Claude how to triage
  a flaky test with the server: find the flakiest tests, read the history, look for an existing
  bug, and only then draft a new one. It never files a bug. A test checks the skill's front matter
  and that every tool it names exists on the server.
- **REQ-CC-004:** The server offers an MCP prompt, `triage_flaky_test`, with a required `project`
  and optional `branch`, so clients other than Claude Code get the same steps. It names the same
  tools as the skill.

## CI (`REQ-CI`)

- **REQ-CI-001:** CI runs lint, type check, unit and contract tests, and the build on every pull
  request and on `main`.
- **REQ-CI-002:** A test starts the built server as a child process over stdio, as Claude Code
  would, and calls a tool against a local fake radar.
- **REQ-CI-003:** A live job runs `npm run test:live` against the live radar and real GitHub on
  every pull request, on `main` and nightly. It only reads. It checks that the radar's real
  answers still parse and keep the radar's rules: scores from 0 to 100, labels that match the
  score (REQ-SCORE-008), flakiest first, and history strips of `P`, `F` and `S`.
