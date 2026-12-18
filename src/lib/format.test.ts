import { describe, expect, it } from "vitest";
import { historyEntry, projectTest, testDetail } from "../test/fixtures.js";
import {
  flippedCommits,
  formatScore,
  formatTestDetail,
  formatTestList,
  historyStrip,
  selectTests,
  toPercent,
} from "./format.js";

describe("toPercent", () => {
  it("REQ-TOOL-003: rounds to a whole percentage like the radar (REQ-SCORE-007)", () => {
    expect(toPercent(0.3392857)).toBe(34);
    expect(toPercent(0.005)).toBe(1);
    expect(toPercent(0.0049)).toBe(0);
  });

  it("REQ-TOOL-003: keeps the percentage between 0 and 100", () => {
    expect(toPercent(1.2)).toBe(100);
    expect(toPercent(-0.1)).toBe(0);
  });
});

describe("formatScore", () => {
  it("REQ-TOOL-003: shows the percentage with the radar's label", () => {
    expect(formatScore(0.3392857, "Flaky")).toBe("34% Flaky");
    expect(formatScore(0, "Stable")).toBe("0% Stable");
  });

  it("REQ-TOOL-003: shows 'Not enough data' when there is no score", () => {
    expect(formatScore(null, null)).toBe("Not enough data");
  });

  it("REQ-TOOL-003: shows the percentage alone when the radar sends no label", () => {
    expect(formatScore(0.05, null)).toBe("5%");
  });
});

describe("selectTests", () => {
  const tests = [
    projectTest({ testId: "a", score: 0.4, label: "Flaky" }),
    projectTest({ testId: "b", score: null, label: null }),
    projectTest({ testId: "c", score: 0.05, label: "Watch" }),
    projectTest({ testId: "d", score: 0, label: "Stable" }),
  ];

  it("REQ-TOOL-002: keeps the radar's order and leaves out tests with no score", () => {
    const result = selectTests(tests, { limit: 10, includeUnscored: false });
    expect(result.tests.map((t) => t.testId)).toEqual(["a", "c", "d"]);
    expect(result.matched).toBe(3);
    expect(result.unscoredLeftOut).toBe(1);
  });

  it("REQ-TOOL-002: includes tests with no score when asked", () => {
    const result = selectTests(tests, { limit: 10, includeUnscored: true });
    expect(result.tests.map((t) => t.testId)).toEqual(["a", "b", "c", "d"]);
  });

  it("REQ-TOOL-002: filters by label", () => {
    const result = selectTests(tests, { limit: 10, includeUnscored: true, label: "Watch" });
    expect(result.tests.map((t) => t.testId)).toEqual(["c"]);
  });

  it("REQ-TOOL-002: applies the limit after filtering and reports how many matched", () => {
    const result = selectTests(tests, { limit: 1, includeUnscored: false });
    expect(result.tests.map((t) => t.testId)).toEqual(["a"]);
    expect(result.matched).toBe(3);
  });
});

describe("historyStrip", () => {
  it("REQ-TOOL-004: writes P, F and S oldest first", () => {
    expect(historyStrip(testDetail().history)).toBe("PFSFPP");
  });

  it("REQ-TOOL-004: writes ? for a status it does not know", () => {
    expect(historyStrip([historyEntry({ status: "timedOut" })])).toBe("?");
  });

  it("REQ-TOOL-004: is empty when there are no results", () => {
    expect(historyStrip([])).toBe("");
  });
});

describe("flippedCommits", () => {
  it("REQ-TOOL-005: lists commits with both a pass and a fail, newest first", () => {
    const flips = flippedCommits(testDetail().history);
    expect(flips).toEqual([
      { commitSha: "ccccccc3", branch: "feature/pay", passed: 1, failed: 1, lastRunAt: "2026-12-12T11:00:00.000Z" },
      { commitSha: "aaaaaaa1", branch: "main", passed: 1, failed: 1, lastRunAt: "2026-12-10T11:00:00.000Z" },
    ]);
  });

  it("REQ-TOOL-005: ignores a regression and fix across two commits (REQ-SCORE-012)", () => {
    const history = [
      historyEntry({ commitSha: "x1", status: "failed" }),
      historyEntry({ commitSha: "x1", status: "failed" }),
      historyEntry({ commitSha: "x2", status: "passed" }),
    ];
    expect(flippedCommits(history)).toEqual([]);
  });

  it("REQ-TOOL-005: does not count skipped results as a pass or a fail (REQ-SCORE-001)", () => {
    const history = [
      historyEntry({ commitSha: "x1", status: "failed" }),
      historyEntry({ commitSha: "x1", status: "skipped" }),
    ];
    expect(flippedCommits(history)).toEqual([]);
  });
});

describe("formatTestList", () => {
  it("REQ-TOOL-002: summarises the project, branch and each test with its ID", () => {
    const tests = [projectTest(), projectTest({ testId: "t2", name: "saves card", score: 0.05, label: "Watch", flippedCommits: 1, lastFailureAt: null })];
    const text = formatTestList({ slug: "demo-shop", name: "Demo shop" }, { tests, matched: 5, unscoredLeftOut: 0 }, "main");
    expect(text).toBe(
      [
        "Demo shop (demo-shop), branch main: showing 2 of 5 matching tests, flakiest first.",
        "1. 34% Flaky - web/checkout > applies discount code. 14 of 46 repeated commits flipped. Last failed 2026-12-18. id: test_checkout_discount",
        "2. 5% Watch - web/checkout > saves card. 1 of 46 repeated commits flipped. No failures. id: t2",
      ].join("\n"),
    );
  });

  it("REQ-TOOL-002: says so when no test matches", () => {
    const text = formatTestList({ slug: "demo-shop", name: "Demo shop" }, { tests: [], matched: 0, unscoredLeftOut: 0 }, undefined);
    expect(text).toBe("Demo shop (demo-shop), all branches: no matching tests.");
  });

  it("REQ-TOOL-002: says how many tests were left out for having no score", () => {
    const empty = formatTestList({ slug: "demo-shop", name: "Demo shop" }, { tests: [], matched: 0, unscoredLeftOut: 4 }, undefined);
    expect(empty).toBe(
      "Demo shop (demo-shop), all branches: no matching tests. 4 tests have no score yet (Not enough data); set includeUnscored to list them.",
    );
    const some = formatTestList({ slug: "demo-shop", name: "Demo shop" }, { tests: [projectTest()], matched: 1, unscoredLeftOut: 2 }, undefined);
    expect(some.split("\n").at(-1)).toBe("2 tests have no score yet (Not enough data); set includeUnscored to list them.");
  });
});

describe("formatTestDetail", () => {
  it("REQ-TOOL-004: summarises score, strip, flipped commits and the latest failure", () => {
    expect(formatTestDetail(testDetail())).toBe(
      [
        "web/checkout > applies discount code (project Demo shop, demo-shop)",
        "Score: 34% Flaky. 14 of 46 commits that ran more than once flipped. 108 counted results.",
        "Last 6 results, oldest first (P passed, F failed, S skipped): PFSFPP",
        "Commits with both a pass and a fail, newest first:",
        "- ccccccc on feature/pay: 1 passed, 1 failed, last run 2026-12-12",
        "- aaaaaaa on main: 1 passed, 1 failed, last run 2026-12-10",
        "Latest failure 2026-12-12 on ccccccc: Timeout 5000ms exceeded waiting for [data-testid=\"discount-total\"]",
        "Run: https://ci.example.com/runs/4",
      ].join("\n"),
    );
  });

  it("REQ-TOOL-004: handles a test with no score, no flips and no failure", () => {
    const detail = testDetail({
      score: { score: null, countedResults: 3, repeatedCommits: 0, flippedCommits: 0, label: null },
      history: [historyEntry()],
      latestFailure: null,
    });
    expect(formatTestDetail(detail)).toBe(
      [
        "web/checkout > applies discount code (project Demo shop, demo-shop)",
        "Score: Not enough data. 0 of 0 commits that ran more than once flipped. 3 counted results.",
        "Last 1 results, oldest first (P passed, F failed, S skipped): P",
        "No commit in these results has both a pass and a fail.",
        "No failures recorded.",
      ].join("\n"),
    );
  });
});
