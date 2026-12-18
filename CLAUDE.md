# qa-radar-mcp

An MCP server that lets Claude query test results from
[Flaky Test Radar](https://github.com/KhushKelowna/flaky-test-radar) and search for duplicate
bugs. Part of the author's AI-first QA portfolio, written with Claude Code.

## Source of truth

- `docs/requirements.md` holds this repo's requirements (`REQ-API`, `REQ-TOOL`, `REQ-DUP`,
  `REQ-BUG`, `REQ-CC`, `REQ-CI`).
  Update it first when behaviour changes, and reference the IDs in test names, e.g.
  `it("REQ-TOOL-002: leaves out tests with no score")`.
- The radar's own rules (score, labels, read API) live in its `specs/`. Never re-define them here;
  reference `REQ-SCORE-…` and `REQ-MOB-…` instead.

## Stack

- TypeScript (strict, ES modules), `@modelcontextprotocol/sdk`, `zod`, Vitest, ESLint. Node 22+.
- stdio transport. Built with `tsc` to `dist/` (not committed).

## Code rules

- Pure logic (schemas, formatting, ranking) goes in `src/lib/` with no network or file access,
  and every exported function there gets unit tests, written first.
- `src/radar-client.ts` is the only code that talks to the radar, and `src/bug-sources.ts` the
  only code that talks to GitHub. Its `fetch` is injectable so
  tests never touch the network.
- Validate all external input (tool arguments, radar responses, environment) with zod at the boundary.
- No `any`. No paid APIs or API keys. Read-only: the server never writes to the radar.
- Tool errors are returned as `isError` results with a message that tells the model what to do
  next. Never throw out of a tool handler.
- Test data is synthetic (`src/test/fixtures.ts`, `data/`). Never commit real company data.
- Duplicate search thresholds change only together with the evaluation set (REQ-DUP-010), and the
  README's evaluation table is updated with them.

## Commands

- `npm run lint` / `npm run typecheck` / `npm test` / `npm run build`
- `npm run dev` runs the server from source over stdio.
- `npm run test:live` runs read-only checks against the live radar and GitHub (needs the network).
- When adding a tool, update `.claude/settings.json` (only if it is read-only) and the skill if it
  belongs in triage. `src/claude-code.test.ts` fails until they agree.
- Run all of them before every commit. CI runs all of them. Never merge with CI red or still running.

## Git workflow

- One milestone per branch and PR. Small Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`,
  `chore:`, `ci:`). Keep the `Co-Authored-By: Claude` trailer.
- PR descriptions list the requirement IDs covered and how the change was verified.

## Where Claude should ask instead of guessing

- New dependencies beyond the stack above.
- Anything that writes to the radar or GitHub, or that needs a paid API.
