/** Formatting for duplicate search results (REQ-DUP-003, 004) and bug drafts (REQ-BUG). */
import { flippedCommits, formatScore, historyStrip, shortSha, toPercent } from "./format.js";
import type { TestDetail } from "./radar-schemas.js";
import { RELATED, type Match } from "./similarity.js";

const MAX_QUOTE = 1000;
const MAX_EVIDENCE = 5;

/** A fenced block the text cannot break out of (REQ-BUG-003). */
export function codeBlock(text: string): string {
  const cut = text.length > MAX_QUOTE ? `${text.slice(0, MAX_QUOTE)}... (cut)` : text;
  return `\`\`\`text\n${cut.replace(/`{3,}/g, "``")}\n\`\`\``;
}

function percent(score: number): string {
  return `${toPercent(score)}%`;
}

export function formatMatches(matches: readonly Match[], searched: number, sources: readonly string[]): string {
  const scope = `Searched ${searched} bugs in ${sources.join(", ")}.`;
  if (matches.length === 0) {
    return `${scope} No similar bug found (nothing scored ${percent(RELATED)} or more).`;
  }
  const lines = matches.map((match, index) => {
    const { bug } = match;
    const link = bug.url ? ` ${bug.url}` : "";
    return (
      `${index + 1}. ${bug.id} "${bug.title}" (${bug.state}, ${bug.source}): ${percent(match.score)} ${match.verdict}. ` +
      `Shared terms: ${match.sharedTerms.join(", ")}.${link}`
    );
  });
  return [`${scope} ${matches.length} similar:`, ...lines].join("\n");
}

export interface BugDraft {
  title: string;
  labels: string[];
  body: string;
  /** Text to search for duplicates with (REQ-BUG-002). */
  searchText: string;
}

export function draftBugReport(test: TestDetail): BugDraft {
  const name = `${test.suite} > ${test.name}`;
  const { score } = test;
  const scoreText = score.score === null ? "score: Not enough data" : `${percent(score.score)} flaky`;
  const area = test.suite.split("/")[0];
  const flips = flippedCommits(test.history);
  const flaky = score.flippedCommits > 0 || flips.length > 0; // REQ-BUG-005
  const labels = [...(flaky ? ["flaky-test"] : []), ...(area ? [area] : [])];

  const evidence =
    flips.length === 0
      ? [`No commit in the last ${test.history.length} results has both a pass and a fail.`]
      : [
          `Commits in the last ${test.history.length} results with both a pass and a fail, newest first:`,
          "",
          ...flips
            .slice(0, MAX_EVIDENCE)
            .map(
              (f) =>
                `- \`${shortSha(f.commitSha)}\` on \`${f.branch}\`: ${f.passed} passed, ${f.failed} failed, last run ${f.lastRunAt.slice(0, 10)}`,
            ),
          ...(flips.length > MAX_EVIDENCE ? [`- and ${flips.length - MAX_EVIDENCE} more.`] : []),
        ];

  const failure = test.latestFailure;
  const failureLines = failure
    ? [
        `${failure.startedAt.slice(0, 10)} on \`${shortSha(failure.commitSha)}\`.${failure.runUrl ? ` [CI run](${failure.runUrl})` : ""}`,
        "",
        codeBlock(failure.message ?? "(no message)"),
      ]
    : ["No failure recorded."];

  const body = [
    "## Summary",
    "",
    `\`${name}\` in project ${test.project.name} (\`${test.project.slug}\`) ` +
      (flaky
        ? "both passed and failed on the same commit. "
        : "has no commit on which it both passed and failed, so nothing shows it is flaky. ") +
      `Flaky score ${formatScore(score.score, score.label)}: ${score.flippedCommits} of ${score.repeatedCommits} commits ` +
      `that ran more than once flipped (${score.countedResults} counted results).`,
    "",
    "## Evidence",
    "",
    ...evidence,
    "",
    `Results oldest first (P passed, F failed, S skipped): \`${historyStrip(test.history)}\``,
    "",
    "## Latest failure",
    "",
    ...failureLines,
    "",
    "## Expected",
    "",
    "The test gives the same result every time it runs on the same commit.",
  ].join("\n");

  const searchText = failure?.message ? `${name}. ${failure.message}` : name;
  return { title: `${flaky ? "Flaky test" : "Not confirmed flaky"}: ${name} (${scoreText})`, labels, body, searchText };
}

export type DuplicateSearch =
  | { matches: readonly Match[]; searched: number; sources: readonly string[] }
  | { error: string };

export function formatDuplicateSection(search: DuplicateSearch): string {
  const heading = "## Possible duplicates\n\n";
  if ("error" in search) {
    return `${heading}The duplicate search failed: ${search.error} Search by hand before filing.`;
  }
  const scope = `Searched ${search.searched} bugs in ${search.sources.join(", ")}.`;
  if (search.matches.length === 0) return `${heading}${scope} None found.`;
  const lines = search.matches.map((match) => {
    const label = `${match.bug.id} ${match.bug.title}`;
    const linked = match.bug.url ? `[${label}](${match.bug.url})` : label;
    return `- ${linked} (${match.bug.state}): ${percent(match.score)} ${match.verdict}`;
  });
  return `${heading}${scope} Check these before filing:\n\n${lines.join("\n")}`;
}
