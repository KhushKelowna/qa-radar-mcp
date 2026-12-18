# qa-radar-mcp

An [MCP](https://modelcontextprotocol.io) server that lets Claude query test results from
[Flaky Test Radar](https://github.com/KhushKelowna/flaky-test-radar) and search for duplicate
bugs before filing a new one. Built with Claude Code as part of an AI-first QA portfolio.

Ask Claude things like "which tests are flakiest in demo-shop on main?", "why is the discount
code test flaky?" or "draft a bug for it, and check it isn't already reported", and it answers
from live data instead of guessing.

## Tools

| Tool | What it does |
| --- | --- |
| `list_projects` | Lists the radar's projects (slug and name). |
| `list_flaky_tests` | Lists a project's tests flakiest first, with score, label and last failure. Filters: `branch`, `label`, `limit`, `includeUnscored`. |
| `get_test_history` | One test's score, last 50 results as a `P`/`F`/`S` strip, the commits where it both passed and failed, and its latest failure with the CI link. |
| `find_similar_issues` | Ranks existing bugs by similarity to a new one, each with a verdict (likely duplicate or related) and the shared terms that explain it. Filters: `repo`, `state`, `limit`. |
| `draft_bug_report` | Drafts a Markdown bug report for a flaky test (summary, flipped commits, latest failure, labels) and lists possible duplicates. It never files anything. |

Every tool is read-only. Each returns a short text summary for the model and structured content
that matches a declared output schema. Scores use the radar's own rules
([specs/02-flaky-score.md](https://github.com/KhushKelowna/flaky-test-radar/blob/main/specs/02-flaky-score.md)).

Example (`get_test_history` on the live demo data):

```text
web/checkout > applies discount code (project Demo shop, demo-shop)
Score: 34% Flaky. 14 of 46 commits that ran more than once flipped. 108 counted results.
Last 50 results, oldest first (P passed, F failed, S skipped): FPFPPPPFPPPPPPPFPPFPPFPPPPPFPFPPPPPFPPPPPPFPFPFPPP
Commits with both a pass and a fail, newest first:
- 4c7f8d7 on main: 1 passed, 1 failed, last run 2026-12-18
- a4d2512 on main: 1 passed, 1 failed, last run 2026-12-17
...
Latest failure 2026-12-18 on 4c7f8d7: Timeout 5000ms exceeded waiting for [data-testid="discount-total"]
```

Example (`draft_bug_report` on a live demo test, shortened):

```text
# Flaky test: mobile/profile > avatar updates on save (27% flaky)

Suggested labels: flaky-test, mobile
...
## Possible duplicates

Searched 16 bugs in demo-shop bug tracker (synthetic demo data). Check these before filing:

- DEMO-103 Avatar image keeps loading after saving profile on Android (open): 40% likely duplicate

This is a draft. Nothing was filed.
```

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

## License

MIT
