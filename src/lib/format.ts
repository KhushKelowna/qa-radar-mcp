/**
 * Pure formatting for tool results. Scores follow the radar's rules in
 * flaky-test-radar/specs/02-flaky-score.md (REQ-SCORE-001, 004, 007, 012).
 */
import type { HistoryEntry, Project, ProjectTest, TestDetail } from "./radar-schemas.js";

export const LABELS = ["Flaky", "Watch", "Stable"] as const;
export type Label = (typeof LABELS)[number];

/** Whole percentage from 0 to 100, rounded the same way as the radar (REQ-SCORE-007). */
export function toPercent(score: number): number {
  return Math.min(100, Math.max(0, Math.round(score * 100)));
}

export function formatScore(score: number | null, label: string | null): string {
  if (score === null) return "Not enough data";
  const percent = `${toPercent(score)}%`;
  return label ? `${percent} ${label}` : percent;
}

export interface Selection {
  tests: ProjectTest[];
  /** How many tests matched the filters before the limit. */
  matched: number;
  /** How many tests were left out only because they have no score yet. */
  unscoredLeftOut: number;
}

export function selectTests(
  tests: readonly ProjectTest[],
  options: { limit: number; includeUnscored: boolean; label?: Label },
): Selection {
  const unscoredLeftOut = options.includeUnscored || options.label ? 0 : tests.filter((t) => t.score === null).length;
  const matching = tests.filter((test) => {
    if (test.score === null && !options.includeUnscored) return false;
    if (options.label && test.label !== options.label) return false;
    return true;
  });
  return { tests: matching.slice(0, options.limit), matched: matching.length, unscoredLeftOut };
}

const STRIP_CHARS: Record<string, string> = { passed: "P", failed: "F", skipped: "S" };

/** Results oldest first as P, F and S (REQ-TOOL-004). */
export function historyStrip(history: readonly HistoryEntry[]): string {
  return history.map((entry) => STRIP_CHARS[entry.status] ?? "?").join("");
}

export interface FlippedCommit {
  commitSha: string;
  branch: string;
  passed: number;
  failed: number;
  lastRunAt: string;
}

/** Commits with both a pass and a fail, newest first (REQ-TOOL-005, REQ-SCORE-004). */
export function flippedCommits(history: readonly HistoryEntry[]): FlippedCommit[] {
  const byCommit = new Map<string, FlippedCommit>();
  for (const entry of history) {
    if (entry.status !== "passed" && entry.status !== "failed") continue;
    const commit = byCommit.get(entry.commitSha) ?? {
      commitSha: entry.commitSha,
      branch: entry.branch,
      passed: 0,
      failed: 0,
      lastRunAt: entry.startedAt,
    };
    if (entry.status === "passed") commit.passed += 1;
    else commit.failed += 1;
    if (entry.startedAt > commit.lastRunAt) {
      commit.lastRunAt = entry.startedAt;
      commit.branch = entry.branch;
    }
    byCommit.set(entry.commitSha, commit);
  }
  return [...byCommit.values()]
    .filter((commit) => commit.passed > 0 && commit.failed > 0)
    .sort((a, b) => b.lastRunAt.localeCompare(a.lastRunAt));
}

export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

function day(iso: string): string {
  return iso.slice(0, 10);
}

function testTitle(test: { suite: string; name: string }): string {
  return `${test.suite} > ${test.name}`;
}

export function formatTestList(project: Project, selection: Selection, branch: string | undefined): string {
  const scope = `${project.name} (${project.slug}), ${branch ? `branch ${branch}` : "all branches"}`;
  const unscored =
    selection.unscoredLeftOut > 0
      ? `${selection.unscoredLeftOut} tests have no score yet (Not enough data); set includeUnscored to list them.`
      : "";
  if (selection.tests.length === 0) return [`${scope}: no matching tests.`, unscored].filter(Boolean).join(" ");
  const lines = selection.tests.map((test, index) => {
    const failure = test.lastFailureAt ? `Last failed ${day(test.lastFailureAt)}.` : "No failures.";
    return (
      `${index + 1}. ${formatScore(test.score, test.label)} - ${testTitle(test)}. ` +
      `${test.flippedCommits} of ${test.repeatedCommits} repeated commits flipped. ${failure} id: ${test.testId}`
    );
  });
  const header = `${scope}: showing ${selection.tests.length} of ${selection.matched} matching tests, flakiest first.`;
  return [header, ...lines, ...(unscored ? [unscored] : [])].join("\n");
}

export function formatTestDetail(test: TestDetail): string {
  const { score } = test;
  const lines = [
    `${testTitle(test)} (project ${test.project.name}, ${test.project.slug})`,
    `Score: ${formatScore(score.score, score.label)}. ${score.flippedCommits} of ${score.repeatedCommits} ` +
      `commits that ran more than once flipped. ${score.countedResults} counted results.`,
    `Last ${test.history.length} results, oldest first (P passed, F failed, S skipped): ${historyStrip(test.history)}`,
  ];
  const flips = flippedCommits(test.history);
  if (flips.length === 0) {
    lines.push("No commit in these results has both a pass and a fail.");
  } else {
    lines.push("Commits with both a pass and a fail, newest first:");
    for (const flip of flips) {
      lines.push(
        `- ${shortSha(flip.commitSha)} on ${flip.branch}: ${flip.passed} passed, ${flip.failed} failed, last run ${day(flip.lastRunAt)}`,
      );
    }
  }
  const failure = test.latestFailure;
  if (!failure) {
    lines.push("No failures recorded.");
  } else {
    lines.push(
      `Latest failure ${day(failure.startedAt)} on ${shortSha(failure.commitSha)}: ${failure.message ?? "(no message)"}`,
    );
    if (failure.runUrl) lines.push(`Run: ${failure.runUrl}`);
  }
  return lines.join("\n");
}
