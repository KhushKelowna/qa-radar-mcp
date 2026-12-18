# qa-radar-mcp

An [MCP](https://modelcontextprotocol.io) server that lets Claude query test results from
[Flaky Test Radar](https://github.com/KhushKelowna/flaky-test-radar) and, in a later milestone,
search for duplicate bugs. Built with Claude Code as part of an AI-first QA portfolio.

Ask Claude things like "which tests are flakiest in demo-shop on main?" or "why is the discount
code test flaky?" and it answers from live data instead of guessing.

## Tools

| Tool | What it does |
| --- | --- |
| `list_projects` | Lists the radar's projects (slug and name). |
| `list_flaky_tests` | Lists a project's tests flakiest first, with score, label and last failure. Filters: `branch`, `label`, `limit`, `includeUnscored`. |
| `get_test_history` | One test's score, last 50 results as a `P`/`F`/`S` strip, the commits where it both passed and failed, and its latest failure with the CI link. |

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

## Use it with Claude Code

Needs Node 22 or later. No API keys: the server reads the radar's public read API.

```sh
git clone https://github.com/KhushKelowna/qa-radar-mcp.git
cd qa-radar-mcp && npm ci && npm run build
claude mcp add qa-radar -- node "$PWD/dist/index.js"
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `RADAR_URL` | `https://flaky-test-radar.vercel.app` | Radar to read from, for example `http://localhost:3000`. |
| `RADAR_TIMEOUT_MS` | `10000` | How long to wait for the radar. |

Behind an HTTP proxy, also set `NODE_USE_ENV_PROXY=1` so Node's `fetch` uses `HTTPS_PROXY`.

## How it is tested

- **Unit tests** for the pure logic in `src/lib/` (formatting, score rounding, flipped commits,
  input and config validation), written first.
- **Contract tests** (`src/server.test.ts`) connect a real MCP client to the server over an
  in-memory transport, so they check what Claude sees: tool names, annotations, schemas, results
  and errors. A fake radar sits behind it.
- **A stdio test** builds the server and starts it as a child process, the way Claude Code does.

Requirements are in [docs/requirements.md](docs/requirements.md); test names reference their IDs.

```sh
npm run lint && npm run typecheck && npm test && npm run build
```

## License

MIT
