/** Synthetic radar data for tests. Never real company data. */
import type { HistoryEntry, ProjectTest, TestDetail } from "../lib/radar-schemas.js";

export function projectTest(overrides: Partial<ProjectTest> = {}): ProjectTest {
  return {
    testId: "test_checkout_discount",
    suite: "web/checkout",
    name: "applies discount code",
    score: 0.34,
    countedResults: 108,
    repeatedCommits: 46,
    flippedCommits: 14,
    label: "Flaky",
    lastFailureAt: "2026-12-18T10:05:00.000Z",
    ...overrides,
  };
}

export function historyEntry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    resultId: "r1",
    status: "passed",
    durationMs: 900,
    commitSha: "aaaaaaa1111111111111111111111111111111aa",
    branch: "main",
    runUrl: "https://ci.example.com/runs/1",
    startedAt: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

export function testDetail(overrides: Partial<TestDetail> = {}): TestDetail {
  return {
    id: "test_checkout_discount",
    suite: "web/checkout",
    name: "applies discount code",
    project: { slug: "demo-shop", name: "Demo shop" },
    score: { score: 0.34, countedResults: 108, repeatedCommits: 46, flippedCommits: 14, label: "Flaky" },
    history: [
      historyEntry({ resultId: "r1", status: "passed", commitSha: "aaaaaaa1", startedAt: "2026-12-10T10:00:00.000Z" }),
      historyEntry({ resultId: "r2", status: "failed", commitSha: "aaaaaaa1", startedAt: "2026-12-10T11:00:00.000Z" }),
      historyEntry({ resultId: "r3", status: "skipped", commitSha: "bbbbbbb2", startedAt: "2026-12-11T10:00:00.000Z" }),
      historyEntry({ resultId: "r4", status: "failed", commitSha: "ccccccc3", branch: "feature/pay", startedAt: "2026-12-12T10:00:00.000Z" }),
      historyEntry({ resultId: "r5", status: "passed", commitSha: "ccccccc3", branch: "feature/pay", startedAt: "2026-12-12T11:00:00.000Z" }),
      historyEntry({ resultId: "r6", status: "passed", commitSha: "ddddddd4", startedAt: "2026-12-13T10:00:00.000Z" }),
    ],
    latestFailure: {
      message: 'Timeout 5000ms exceeded waiting for [data-testid="discount-total"]',
      runUrl: "https://ci.example.com/runs/4",
      startedAt: "2026-12-12T10:00:00.000Z",
      commitSha: "ccccccc3",
    },
    ...overrides,
  };
}
