import { describe, expect, it } from "vitest";
import { historyEntry, testDetail } from "../test/fixtures.js";
import { codeBlock, draftBugReport, formatMatches, formatDuplicateSection } from "./bug-report.js";
import type { Match } from "./similarity.js";

const match: Match = {
  bug: { id: "#12", title: "Discount total never appears", body: null, state: "open", url: "https://github.com/o/r/issues/12", source: "o/r" },
  score: 0.4567,
  verdict: "likely duplicate",
  sharedTerms: ["discount total", "timeout"],
};

describe("codeBlock", () => {
  it("REQ-BUG-003: fences the text", () => {
    expect(codeBlock("Error: boom")).toBe("```text\nError: boom\n```");
  });

  it("REQ-BUG-003: shortens backtick runs so the text cannot close the block", () => {
    expect(codeBlock("a ``` b ```` c")).toBe("```text\na `` b `` c\n```");
  });

  it("REQ-BUG-003: cuts the text to 1000 characters", () => {
    const block = codeBlock("x".repeat(1500));
    expect(block).toContain(`${"x".repeat(1000)}... (cut)`);
    expect(block).not.toContain("x".repeat(1001));
  });
});

describe("formatMatches", () => {
  it("REQ-DUP-004: shows number, title, state, score, verdict, shared terms and link", () => {
    expect(formatMatches([match], 16, ["o/r"])).toBe(
      [
        "Searched 16 bugs in o/r. 1 similar:",
        '1. #12 "Discount total never appears" (open, o/r): 46% likely duplicate. Shared terms: discount total, timeout. https://github.com/o/r/issues/12',
      ].join("\n"),
    );
  });

  it("REQ-DUP-003: says when nothing similar was found and how many bugs were searched", () => {
    expect(formatMatches([], 16, ["demo bugs", "o/r"])).toBe(
      "Searched 16 bugs in demo bugs, o/r. No similar bug found (nothing scored 15% or more).",
    );
  });

  it("REQ-DUP-004: leaves out the link when the bug has none", () => {
    const noLink = { ...match, bug: { ...match.bug, url: null } };
    expect(formatMatches([noLink], 1, ["demo"])).not.toContain("http");
  });
});

describe("draftBugReport", () => {
  it("REQ-BUG-001: titles the report with the test and its score, and suggests labels", () => {
    const draft = draftBugReport(testDetail());
    expect(draft.title).toBe("Flaky test: web/checkout > applies discount code (34% flaky)");
    expect(draft.labels).toEqual(["flaky-test", "web"]);
  });

  it("REQ-BUG-001: writes summary, evidence, latest failure and run link in Markdown", () => {
    expect(draftBugReport(testDetail()).body).toBe(
      [
        "## Summary",
        "",
        "`web/checkout > applies discount code` in project Demo shop (`demo-shop`) both passed and failed on the same commit. Flaky score 34% Flaky: 14 of 46 commits that ran more than once flipped (108 counted results).",
        "",
        "## Evidence",
        "",
        "Commits in the last 6 results with both a pass and a fail, newest first:",
        "",
        "- `ccccccc` on `feature/pay`: 1 passed, 1 failed, last run 2026-12-12",
        "- `aaaaaaa` on `main`: 1 passed, 1 failed, last run 2026-12-10",
        "",
        "Results oldest first (P passed, F failed, S skipped): `PFSFPP`",
        "",
        "## Latest failure",
        "",
        "2026-12-12 on `ccccccc`. [CI run](https://ci.example.com/runs/4)",
        "",
        "```text",
        'Timeout 5000ms exceeded waiting for [data-testid="discount-total"]',
        "```",
        "",
        "## Expected",
        "",
        "The test gives the same result every time it runs on the same commit.",
      ].join("\n"),
    );
  });

  it("REQ-BUG-001: lists at most 5 flipped commits", () => {
    const history = Array.from({ length: 7 }, (_, i) => [
      historyEntry({ commitSha: `sha${i}`, status: "passed", startedAt: `2026-12-1${i}T10:00:00.000Z` }),
      historyEntry({ commitSha: `sha${i}`, status: "failed", startedAt: `2026-12-1${i}T11:00:00.000Z` }),
    ]).flat();
    const body = draftBugReport(testDetail({ history })).body;
    expect(body.match(/^- `sha/gm)).toHaveLength(5);
    expect(body).toContain("and 2 more.");
  });

  it("REQ-BUG-001: handles a test with no score, no flips and no failure", () => {
    const draft = draftBugReport(
      testDetail({
        score: { score: null, countedResults: 3, repeatedCommits: 0, flippedCommits: 0, label: null },
        history: [historyEntry()],
        latestFailure: null,
      }),
    );
    expect(draft.title).toBe("Not confirmed flaky: web/checkout > applies discount code (score: Not enough data)");
    expect(draft.body).toContain("No commit in the last 1 results has both a pass and a fail.");
    expect(draft.body).toContain("No failure recorded.");
  });

  it("REQ-BUG-005: does not call a test flaky when no commit both passed and failed", () => {
    const draft = draftBugReport(
      testDetail({
        score: { score: 0, countedResults: 20, repeatedCommits: 9, flippedCommits: 0, label: "Stable" },
        history: [historyEntry({ status: "failed", commitSha: "a1" }), historyEntry({ status: "passed", commitSha: "b2" })],
      }),
    );
    expect(draft.title).toBe("Not confirmed flaky: web/checkout > applies discount code (0% flaky)");
    expect(draft.labels).toEqual(["web"]);
    expect(draft.body).toContain("has no commit on which it both passed and failed, so nothing shows it is flaky. Flaky score 0% Stable");
  });

  it("REQ-BUG-005: trusts the score when the flips are older than the history shown", () => {
    const draft = draftBugReport(testDetail({ history: [historyEntry()] }));
    expect(draft.labels).toContain("flaky-test");
    expect(draft.body).toContain("both passed and failed on the same commit.");
  });

  it("REQ-BUG-002: builds the duplicate search text from the test and failure message", () => {
    expect(draftBugReport(testDetail()).searchText).toBe(
      'web/checkout > applies discount code. Timeout 5000ms exceeded waiting for [data-testid="discount-total"]',
    );
  });
});

describe("formatDuplicateSection", () => {
  it("REQ-BUG-002: lists possible duplicates with links", () => {
    expect(formatDuplicateSection({ matches: [match], searched: 16, sources: ["o/r"] })).toBe(
      [
        "## Possible duplicates",
        "",
        "Searched 16 bugs in o/r. Check these before filing:",
        "",
        "- [#12 Discount total never appears](https://github.com/o/r/issues/12) (open): 46% likely duplicate",
      ].join("\n"),
    );
  });

  it("REQ-BUG-002: says when no duplicate was found", () => {
    expect(formatDuplicateSection({ matches: [], searched: 3, sources: ["o/r"] })).toBe(
      "## Possible duplicates\n\nSearched 3 bugs in o/r. None found.",
    );
  });

  it("REQ-BUG-002: explains a failed search", () => {
    expect(formatDuplicateSection({ error: "GitHub rate limit." })).toBe(
      "## Possible duplicates\n\nThe duplicate search failed: GitHub rate limit. Search by hand before filing.",
    );
  });
});
