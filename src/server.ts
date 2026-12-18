/**
 * The MCP server and its tools (REQ-TOOL). Handlers stay thin: the radar client fetches,
 * src/lib/format.ts shapes the answer.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  flippedCommits,
  formatTestDetail,
  formatTestList,
  historyStrip,
  selectTests,
  toPercent,
} from "./lib/format.js";
import { draftBugReport, formatDuplicateSection, formatMatches, type DuplicateSearch } from "./lib/bug-report.js";
import { repoSchema } from "./lib/bug-schemas.js";
import { labelSchema, projectSlugSchema, testIdSchema } from "./lib/inputs.js";
import { buildIndex, rankSimilar, type Match } from "./lib/similarity.js";
import { triagePrompt } from "./lib/triage.js";
import { BugSourceError, collectBugs, type BugSearchSources } from "./bug-sources.js";
import { RadarError, type RadarClient } from "./radar-client.js";

export const SERVER_NAME = "qa-radar";
export const SERVER_VERSION = "0.3.0";

/** REQ-TOOL-006: every tool only reads, from a service outside this machine. */
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

const projectOutput = z.object({ slug: z.string(), name: z.string() });

const listProjectsOutput = z.object({ projects: z.array(projectOutput) });

const listFlakyTestsOutput = z.object({
  project: projectOutput,
  branch: z.string().nullable(),
  matched: z.number().int(),
  unscoredLeftOut: z.number().int(),
  tests: z.array(
    z.object({
      testId: z.string(),
      suite: z.string(),
      name: z.string(),
      scorePercent: z.number().int().nullable(),
      label: z.string().nullable(),
      countedResults: z.number().int(),
      repeatedCommits: z.number().int(),
      flippedCommits: z.number().int(),
      lastFailureAt: z.string().nullable(),
    }),
  ),
});

const getTestHistoryOutput = z.object({
  test: z.object({ id: z.string(), suite: z.string(), name: z.string(), project: projectOutput }),
  scorePercent: z.number().int().nullable(),
  label: z.string().nullable(),
  countedResults: z.number().int(),
  repeatedCommits: z.number().int(),
  flippedCommits: z.number().int(),
  strip: z.string(),
  results: z.array(
    z.object({ status: z.string(), commitSha: z.string(), branch: z.string(), startedAt: z.string() }),
  ),
  flips: z.array(
    z.object({
      commitSha: z.string(),
      branch: z.string(),
      passed: z.number().int(),
      failed: z.number().int(),
      lastRunAt: z.string(),
    }),
  ),
  latestFailure: z
    .object({
      message: z.string().nullable(),
      commitSha: z.string(),
      runUrl: z.string().nullable(),
      startedAt: z.string(),
    })
    .nullable(),
});

const matchOutput = z.object({
  id: z.string(),
  title: z.string(),
  state: z.enum(["open", "closed"]),
  url: z.string().nullable(),
  source: z.string(),
  scorePercent: z.number().int(),
  verdict: z.enum(["likely duplicate", "related"]),
  sharedTerms: z.array(z.string()),
});

const findSimilarIssuesOutput = z.object({
  searched: z.number().int(),
  sources: z.array(z.string()),
  matches: z.array(matchOutput),
});

const draftBugReportOutput = z.object({
  title: z.string(),
  labels: z.array(z.string()),
  body: z.string(),
  possibleDuplicates: z.array(matchOutput),
  duplicateSearchError: z.string().nullable(),
});

function matchData(match: Match): z.infer<typeof matchOutput> {
  const { bug } = match;
  return {
    id: bug.id,
    title: bug.title,
    state: bug.state,
    url: bug.url,
    source: bug.source,
    scorePercent: toPercent(match.score),
    verdict: match.verdict,
    sharedTerms: match.sharedTerms,
  };
}

/** REQ-TOOL-007: text for the model plus structured content; radar errors become tool errors. */
async function answer<T extends Record<string, unknown>>(
  run: () => Promise<{ text: string; data: T }>,
): Promise<CallToolResult> {
  try {
    const { text, data } = await run();
    return { content: [{ type: "text", text }], structuredContent: data };
  } catch (error) {
    const message =
      error instanceof RadarError || error instanceof BugSourceError ? error.message : `Unexpected error: ${error instanceof Error ? error.message : String(error)}`;
    return { isError: true, content: [{ type: "text", text: message }] };
  }
}

export function createServer(radar: RadarClient, bugSources: BugSearchSources): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  server.registerTool(
    "list_projects",
    {
      title: "List radar projects",
      description: "Lists the projects on Flaky Test Radar with their slug and name. Use a slug with list_flaky_tests.",
      outputSchema: listProjectsOutput,
      annotations: READ_ONLY,
    },
    () =>
      answer(async () => {
        const projects = await radar.listProjects();
        const text =
          projects.length === 0
            ? "The radar has no projects yet."
            : ["Projects (slug: name):", ...projects.map((p) => `- ${p.slug}: ${p.name}`)].join("\n");
        return { text, data: { projects } };
      }),
  );

  server.registerTool(
    "list_flaky_tests",
    {
      title: "List flaky tests",
      description:
        "Lists a project's tests flakiest first, with flaky score (share of re-run commits that both passed and failed), " +
        "label and last failure. Tests without enough data are left out unless includeUnscored is true.",
      inputSchema: {
        project: projectSlugSchema,
        branch: z.string().min(1).max(200).optional().describe("Only count runs on this branch, for example main."),
        label: labelSchema.optional().describe("Only tests with this label: Flaky (10%+), Watch (1-9%) or Stable (0%)."),
        limit: z.number().int().min(1).max(100).default(10).describe("Most tests to return, 1 to 100. Default 10."),
        includeUnscored: z.boolean().default(false).describe("Also list tests with no score yet (Not enough data)."),
      },
      outputSchema: listFlakyTestsOutput,
      annotations: READ_ONLY,
    },
    ({ project, branch, label, limit, includeUnscored }) =>
      answer(async () => {
        const result = await radar.projectTests(project, branch);
        const selection = selectTests(result.tests, { limit, includeUnscored, label });
        return {
          text: formatTestList(result.project, selection, branch),
          data: {
            project: result.project,
            branch: branch ?? null,
            matched: selection.matched,
            unscoredLeftOut: selection.unscoredLeftOut,
            tests: selection.tests.map((test) => ({
              testId: test.testId,
              suite: test.suite,
              name: test.name,
              scorePercent: test.score === null ? null : toPercent(test.score),
              label: test.label,
              countedResults: test.countedResults,
              repeatedCommits: test.repeatedCommits,
              flippedCommits: test.flippedCommits,
              lastFailureAt: test.lastFailureAt,
            })),
          },
        };
      }),
  );

  server.registerTool(
    "get_test_history",
    {
      title: "Get a test's history",
      description:
        "Shows one test's flaky score, its recent results oldest first, the commits where it both passed and failed, " +
        "and its latest failure message with a link to the CI run.",
      inputSchema: { testId: testIdSchema },
      outputSchema: getTestHistoryOutput,
      annotations: READ_ONLY,
    },
    ({ testId }) =>
      answer(async () => {
        const test = await radar.testDetail(testId);
        return {
          text: formatTestDetail(test),
          data: {
            test: { id: test.id, suite: test.suite, name: test.name, project: test.project },
            scorePercent: test.score.score === null ? null : toPercent(test.score.score),
            label: test.score.label,
            countedResults: test.score.countedResults,
            repeatedCommits: test.score.repeatedCommits,
            flippedCommits: test.score.flippedCommits,
            strip: historyStrip(test.history),
            results: test.history.map(({ status, commitSha, branch, startedAt }) => ({
              status,
              commitSha,
              branch,
              startedAt,
            })),
            flips: flippedCommits(test.history),
            latestFailure: test.latestFailure
              ? {
                  message: test.latestFailure.message,
                  commitSha: test.latestFailure.commitSha,
                  runUrl: test.latestFailure.runUrl,
                  startedAt: test.latestFailure.startedAt,
                }
              : null,
          },
        };
      }),
  );

  async function searchBugs(text: string, options: { repo?: string; state: "open" | "closed" | "all"; limit: number }) {
    const collected = await collectBugs(bugSources, options.repo);
    const bugs = options.state === "all" ? collected.bugs : collected.bugs.filter((bug) => bug.state === options.state);
    return { matches: rankSimilar(buildIndex(bugs), text, options.limit), searched: bugs.length, sources: collected.sources };
  }

  server.registerTool(
    "find_similar_issues",
    {
      title: "Find similar bugs",
      description:
        "Searches existing bugs for ones similar to a new bug, to avoid filing a duplicate. Pass the new bug's title and " +
        "details (error message, test name). Ranks locally by shared words; each match has a score, a verdict " +
        "(likely duplicate or related) and the shared terms that explain it.",
      inputSchema: {
        text: z.string().min(3).max(5000).describe("The new bug: title plus any details such as the error message."),
        repo: repoSchema.optional().describe("Search only this GitHub repository (owner/name). Default: the configured sources."),
        state: z.enum(["open", "closed", "all"]).default("all").describe("Which bugs to search. Default all."),
        limit: z.number().int().min(1).max(20).default(5).describe("Most matches to return, 1 to 20. Default 5."),
      },
      outputSchema: findSimilarIssuesOutput,
      annotations: READ_ONLY,
    },
    ({ text, repo, state, limit }) =>
      answer(async () => {
        const result = await searchBugs(text, { repo, state, limit });
        return {
          text: formatMatches(result.matches, result.searched, result.sources),
          data: { searched: result.searched, sources: result.sources, matches: result.matches.map(matchData) },
        };
      }),
  );

  server.registerTool(
    "draft_bug_report",
    {
      title: "Draft a bug report for a flaky test",
      description:
        "Drafts a Markdown bug report for a flaky test from its radar history (score, commits that flipped, latest " +
        "failure) and lists possible duplicates from the configured bug sources. It only drafts: nothing is filed.",
      inputSchema: { testId: testIdSchema },
      outputSchema: draftBugReportOutput,
      annotations: READ_ONLY,
    },
    ({ testId }) =>
      answer(async () => {
        const draft = draftBugReport(await radar.testDetail(testId));
        let search: DuplicateSearch;
        try {
          search = await searchBugs(draft.searchText, { state: "all", limit: 5 });
        } catch (error) {
          if (!(error instanceof BugSourceError)) throw error;
          search = { error: error.message };
        }
        const text = [
          `# ${draft.title}`,
          "",
          `Suggested labels: ${draft.labels.join(", ")}`,
          "",
          draft.body,
          "",
          formatDuplicateSection(search),
          "",
          "This is a draft. Nothing was filed.",
        ].join("\n");
        return {
          text,
          data: {
            title: draft.title,
            labels: draft.labels,
            body: draft.body,
            possibleDuplicates: "error" in search ? [] : search.matches.map(matchData),
            duplicateSearchError: "error" in search ? search.error : null,
          },
        };
      }),
  );

  server.registerPrompt(
    "triage_flaky_test",
    {
      title: "Triage a flaky test",
      description:
        "Finds a project's flakiest test, explains its history, checks for an existing bug and drafts a new one if needed.",
      argsSchema: {
        project: projectSlugSchema,
        branch: z.string().min(1).max(200).optional().describe("Only count runs on this branch."),
      },
    },
    ({ project, branch }) => ({
      messages: [{ role: "user", content: { type: "text", text: triagePrompt(project, branch) } }],
    }),
  );

  return server;
}
