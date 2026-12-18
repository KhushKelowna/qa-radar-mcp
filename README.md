# qa-radar-mcp

An [MCP](https://modelcontextprotocol.io) server that lets Claude query test results from
[Flaky Test Radar](https://github.com/KhushKelowna/flaky-test-radar) and search for duplicate
bugs before filing a new one. Built with Claude Code as part of an AI-first QA portfolio.

Ask Claude "which tests are flakiest in demo-shop on main?", "why is the discount code test
flaky?" or "draft a bug for it, and check it isn't already reported", and it answers from live
data instead of guessing. It needs no API key and never writes anything.

Part of an AI-first QA lab built with Claude Code:

| Repo | What it shows |
| --- | --- |
| [flaky-test-radar](https://github.com/KhushKelowna/flaky-test-radar) | The app under test: a dashboard ([live](https://flaky-test-radar.vercel.app)) that collects CI test results and scores flaky tests. |
| [spec-to-test-cases](https://github.com/KhushKelowna/spec-to-test-cases) | AI test design: test cases traced to requirement lines, with confidence scores. |
| [flaky-test-radar-e2e](https://github.com/KhushKelowna/flaky-test-radar-e2e) | Playwright and Appium automation, automation PRs and self-healing locators. |
| **qa-radar-mcp** (this repo) | Gives Claude the radar's results and duplicate bug search as tools. |

```mermaid
flowchart LR
  CC["Claude Code<br/>(skill: triage-flaky-test)"] -- stdio --> S["qa-radar MCP server"]
  S -- "GET /api/..." --> R["Flaky Test Radar<br/>read API"]
  S -- "GET /repos/.../issues" --> G["GitHub issues"]
  S --> F["Bug file or<br/>demo bugs"]
  S --> RANK["Local ranking<br/>(TF-IDF, no model)"]
```

## A triage, step by step

These are the server's real answers on the live demo data (18 December 2026), in the order the
[triage skill](.claude/skills/triage-flaky-test/SKILL.md) calls them.

**1. Which test is flakiest on main?** `list_flaky_tests {"project": "demo-shop", "branch": "main", "limit": 5}`

```text
Demo shop (demo-shop), branch main: showing 5 of 10 matching tests, flakiest first.
1. 33% Flaky - web/checkout > applies discount code. 11 of 37 repeated commits flipped. Last failed 2026-12-18. id: cmxtcit8h0000sp2v4ci8kykl
2. 30% Flaky - mobile/profile > avatar updates on save. 10 of 37 repeated commits flipped. Last failed 2026-12-16. id: cmxtcit8h0005sp2vdqns7y5a
3. 17% Flaky - web/dashboard > loads chart after login. 6 of 37 repeated commits flipped. Last failed 2026-12-18. id: cmxtcit8h0002sp2v5kvy05nc
...
```

**2. Why is it flaky?** `get_test_history {"testId": "cmxtcit8h0000sp2v4ci8kykl"}`

```text
web/checkout > applies discount code (project Demo shop, demo-shop)
Score: 34% Flaky. 14 of 46 commits that ran more than once flipped. 108 counted results.
Last 50 results, oldest first (P passed, F failed, S skipped): FPFPPPPFPPPPPPPFPPFPPFPPPPPFPFPPPPPFPPPPPPFPFPFPPP
Commits with both a pass and a fail, newest first:
- 4c7f8d7 on main: 1 passed, 1 failed, last run 2026-12-18
- a4d2512 on main: 1 passed, 1 failed, last run 2026-12-17
- a83c922 on main: 1 passed, 1 failed, last run 2026-12-16
- cbc6b04 on main: 1 passed, 1 failed, last run 2026-12-13
- a9c2730 on feature/new-checkout: 1 passed, 1 failed, last run 2026-12-12
...
Latest failure 2026-12-18 on 4c7f8d7: Timeout 5000ms exceeded waiting for [data-testid="discount-total"]
Run: https://github.com/example/demo-shop/actions/runs/1108
```

(The history covers all branches, so its score is 34%. The main-only list says 33%.)

**3. Is it already reported?** `find_similar_issues {"text": "web/checkout > applies discount code. Timeout 5000ms exceeded waiting for [data-testid=\"discount-total\"]"}`

```text
Searched 16 bugs in demo-shop bug tracker (synthetic demo data). 1 similar:
1. DEMO-101 "Checkout: discount total sometimes never appears" (open, demo-shop bug tracker (synthetic demo data)): 34% likely duplicate. Shared terms: total, discount, discount total, checkout, waiting data.
```

There is a likely duplicate, so the skill stops here and suggests adding the new flipped commits
to DEMO-101 instead of filing a new bug. When nothing matches, it calls `draft_bug_report`:

```text
# Flaky test: mobile/profile > avatar updates on save (27% flaky)

Suggested labels: flaky-test, mobile

## Summary
...
## Possible duplicates

Searched 16 bugs in demo-shop bug tracker (synthetic demo data). Check these before filing:

- DEMO-103 Avatar image keeps loading after saving profile on Android (open): 40% likely duplicate

This is a draft. Nothing was filed.
```

## Tools

| Tool | What it does |
| --- | --- |
| `list_projects` | Lists the radar's projects (slug and name). |
| `list_flaky_tests` | Lists a project's tests flakiest first, with score, label and last failure. Filters: `branch`, `label`, `limit`, `includeUnscored`. |
| `get_test_history` | One test's score, last 50 results as a `P`/`F`/`S` strip, the commits where it both passed and failed, and its latest failure with the CI link. |
| `find_similar_issues` | Ranks existing bugs by similarity to a new one, each with a verdict (likely duplicate or related) and the shared terms that explain it. Filters: `repo`, `state`, `limit`. |
| `draft_bug_report` | Drafts a Markdown bug report for a flaky test (summary, flipped commits, latest failure, labels) and lists possible duplicates. It never files anything. |

Every tool is read-only and says so (`readOnlyHint`). Each returns a short text summary for the
model and structured content that matches a declared output schema. Errors (unknown project,
timeout, GitHub rate limit) come back as tool errors that tell the model what to do next. Scores
use the radar's own rules
([specs/02-flaky-score.md](https://github.com/KhushKelowna/flaky-test-radar/blob/main/specs/02-flaky-score.md)).

## How duplicate search works

No model and no paid API: the server ranks bugs locally with TF-IDF weighted cosine similarity
over words and pairs of adjacent words. Words are lowercased and lightly stemmed, and digits
become `0` so `5000ms` matches `3000ms`. Title words count twice. Each match lists the shared
terms that contributed most, so you can see why it matched.

The thresholds (30% likely duplicate, 15% related) are calibrated on a labelled evaluation set,
[data/demo-eval.json](data/demo-eval.json), that runs in CI against the demo bugs:

| Check | Result |
| --- | --- |
| Real duplicate ranked first | 10 of 10 |
| Real duplicate called "likely duplicate" | 9 of 10 (the other is "related") |
| Text with no duplicate called "likely duplicate" | 0 of 4 |

Keyword matching misses duplicates written with different words ("crash" vs "500 error"). That
trade-off keeps it free, fast and explainable.

## Use it with Claude Code

Needs Node 22 or later. No API keys: the server reads the radar's public read API.

**In this repo**, the setup is checked in, so cloning is enough:

```sh
git clone https://github.com/KhushKelowna/qa-radar-mcp.git
cd qa-radar-mcp && npm ci && npm run build
claude
```

Approve the `qa-radar` server when Claude Code asks. Then try:

```text
> /triage-flaky-test demo-shop on main
> Which tests are flakiest in demo-shop? Is the checkout one already reported?
```

What is checked in:

| File | What it does |
| --- | --- |
| [.mcp.json](.mcp.json) | Registers the server as `qa-radar` (`node dist/index.js` over stdio). |
| [.claude/settings.json](.claude/settings.json) | Allows the five read-only tools without a permission prompt. |
| [.claude/skills/triage-flaky-test/SKILL.md](.claude/skills/triage-flaky-test/SKILL.md) | A skill that triages a flaky test: find it, read its history, look for an existing bug, and only then draft one. It never files anything. |

The server also offers the same steps as an MCP prompt, `triage_flaky_test`, for other MCP
clients (in Claude Code it shows up as `/mcp__qa-radar__triage_flaky_test`).

**In any other project**, add it once for your user:

```sh
claude mcp add --scope user qa-radar -- node /path/to/qa-radar-mcp/dist/index.js
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `RADAR_URL` | `https://flaky-test-radar.vercel.app` | Radar to read from, for example `http://localhost:3000`. |
| `RADAR_TIMEOUT_MS` | `10000` | How long to wait for the radar or GitHub. |
| `BUG_REPOS` | none | Comma-separated GitHub repositories to search for duplicates, for example `KhushKelowna/flaky-test-radar`. Issues are read, never written. |
| `BUG_FILE` | none | A JSON file of bugs to search, in the shape of [data/demo-bugs.json](data/demo-bugs.json). |
| `GITHUB_TOKEN` | none | Optional. Raises GitHub's rate limit (60 requests an hour without it). A token with no scopes is enough for public repositories. |

With neither `BUG_REPOS` nor `BUG_FILE`, duplicate search uses the bundled synthetic demo bugs.

Behind an HTTP proxy, also set `NODE_USE_ENV_PROXY=1` so Node's `fetch` uses `HTTPS_PROXY`.

## How it is tested

- **Unit tests** for the pure logic in `src/lib/` (formatting, score rounding, flipped commits,
  similarity ranking, bug drafts, input and config validation), written first.
- **An evaluation** (`src/eval/`) of duplicate search on labelled cases, so ranking changes can't
  quietly get worse.
- **Contract tests** (`src/server.test.ts`) connect a real MCP client to the server over an
  in-memory transport, so they check what Claude sees: tool names, annotations, schemas, results
  and errors. A fake radar and a fake GitHub sit behind it.
- **A stdio test** builds the server and starts it as a child process, the way Claude Code does.
- **Setup tests** start the exact command in `.mcp.json`, and check that every allowed tool exists
  and is read-only and that the skill only names real tools.
- **Live tests** (`npm run test:live`) run the built server against the live radar and real
  GitHub, read-only, on every PR and nightly. The demo data changes daily, so they check rules
  that always hold: labels match scores, flakiest first, valid history strips.

Requirements are in [docs/requirements.md](docs/requirements.md); test names reference their IDs.

```sh
npm run lint && npm run typecheck && npm test && npm run build
```

## Where Claude got it wrong

Claude Code wrote this server, and the tests and live checks caught real mistakes along the way.
Each one is fixed and covered by a test.

| What went wrong | How it was caught | Fix |
| --- | --- | --- |
| The first duplicate thresholds (50% likely duplicate, 25% related) were guesses. On the demo bugs, no real duplicate reached 50%, and two scored under 25%, so they were missed. Lowering to 30% and 15% still called only 6 of 10 real duplicates "likely". | Running known duplicates through the ranking, then the labelled evaluation set. | Added light stemming ("codes" matches "code"). Now all 10 rank first and 9 of 10 are likely duplicates, with no false "likely duplicate". The thresholds can only change with the evaluation set. |
| Stemming showed users clipped words as shared terms ("renam", "previou"). | Reading real output in the live check, not the tests. | Show terms as written in the new bug, and stop stemming words ending in -us and -is. |
| When every test in a project had no score yet, `list_flaky_tests` just said "no matching tests". A model would conclude the project had no tests at all. | Running it on the live `flaky-test-radar` project, where all 79 tests had no score. | The answer now says how many tests were left out and how to list them (REQ-TOOL-002). |
| An error message ended in two full stops ("Database down.."). | The unit test's exact expected message. | Reworded so the radar's own message is quoted after the sentence. |
| The live check could not reach the radar at all: Node's `fetch` ignores `HTTPS_PROXY`. | The first live run, behind a proxy. | Documented `NODE_USE_ENV_PROXY=1`; no code change needed. |
| A live check used a fixed test ID, which broke the next day because the demo data is regenerated daily. | The second live run. | Live tests check rules that hold for any data (labels match scores, flakiest first) instead of fixed IDs. |

Not yet verified: running the triage skill end to end inside Claude Code, because the cloud
session that built this could not sign Claude Code in. The setup itself is covered by tests that
start the exact `.mcp.json` command.

## How it was built

Four milestones, one pull request each, all written with Claude Code and merged with CI green:

1. [Test result tools](https://github.com/KhushKelowna/qa-radar-mcp/pull/1): the server, three tools, contract tests through a real MCP client.
2. [Duplicate bug search](https://github.com/KhushKelowna/qa-radar-mcp/pull/2): local ranking, the evaluation set, bug drafts.
3. [Claude Code wiring](https://github.com/KhushKelowna/qa-radar-mcp/pull/3): `.mcp.json`, permissions, the triage skill and prompt, live CI.
4. This README.

Requirements come first in [docs/requirements.md](docs/requirements.md), and every test name
starts with the requirement it covers.

## License

MIT
