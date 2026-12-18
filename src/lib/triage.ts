/** The triage steps behind the triage_flaky_test prompt (REQ-CC-004) and the skill (REQ-CC-003). */

export const TRIAGE_TOOLS = ["list_flaky_tests", "get_test_history", "find_similar_issues", "draft_bug_report"] as const;

export function triagePrompt(project: string, branch?: string): string {
  const scope = branch ? `project ${project} on branch ${branch}` : `project ${project} (all branches)`;
  const branchArg = branch ? `, branch "${branch}"` : "";
  return [
    `Triage the flakiest test in ${scope} on Flaky Test Radar.`,
    "",
    `1. Call list_flaky_tests with project "${project}"${branchArg} and limit 5. Pick the test with the highest score.`,
    "   If no test has a score, say so and stop.",
    "2. Call get_test_history for that test. Explain in two or three sentences why it looks flaky: how many",
    "   commits flipped, whether the flips are recent, and what the latest failure message points to.",
    "3. Call find_similar_issues with the test name and the latest failure message.",
    "   If there is a likely duplicate, stop there: link it and say what new evidence could be added to it.",
    "4. Otherwise call draft_bug_report for the test and show the draft.",
    "",
    "Do not file anything. End with one line: the test, its score, and either the existing bug or \"new bug drafted\".",
  ].join("\n");
}
