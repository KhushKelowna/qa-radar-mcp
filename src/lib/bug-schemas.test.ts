import { describe, expect, it } from "vitest";
import { bugFileSchema, bugsFromFile, bugsFromIssues, githubIssuesSchema, parseRepoList, repoSchema } from "./bug-schemas.js";

describe("bug sources", () => {
  it("REQ-DUP-005: reads a bug file with string or number ids", () => {
    const file = bugFileSchema.parse({
      source: "tracker",
      bugs: [
        { id: 7, title: "One", state: "open" },
        { id: "BUG-8", title: "Two", body: "Details", state: "closed", url: "https://bugs.example.com/8" },
      ],
    });
    expect(bugsFromFile(file)).toEqual([
      { id: "7", title: "One", body: null, state: "open", url: null, source: "tracker" },
      { id: "BUG-8", title: "Two", body: "Details", state: "closed", url: "https://bugs.example.com/8", source: "tracker" },
    ]);
  });

  it("REQ-DUP-009: rejects a bug file with a missing title or unknown state", () => {
    expect(bugFileSchema.safeParse({ source: "x", bugs: [{ id: 1, state: "open" }] }).success).toBe(false);
    expect(bugFileSchema.safeParse({ source: "x", bugs: [{ id: 1, title: "t", state: "new" }] }).success).toBe(false);
  });

  it("REQ-DUP-006: turns GitHub issues into bugs and leaves out pull requests", () => {
    const issues = githubIssuesSchema.parse([
      { number: 5, title: "Bug", body: null, state: "open", html_url: "https://github.com/o/r/issues/5" },
      { number: 6, title: "A PR", body: "", state: "closed", html_url: "https://github.com/o/r/pull/6", pull_request: {} },
    ]);
    expect(bugsFromIssues("o/r", issues)).toEqual([
      { id: "#5", title: "Bug", body: null, state: "open", url: "https://github.com/o/r/issues/5", source: "o/r" },
    ]);
  });

  it("REQ-DUP-005: parses BUG_REPOS, ignoring blanks and repeats", () => {
    expect(parseRepoList(" o/r, ,o/r,KhushKelowna/flaky-test-radar ")).toEqual(["o/r", "KhushKelowna/flaky-test-radar"]);
    expect(parseRepoList(undefined)).toEqual([]);
  });

  it("REQ-DUP-005: rejects a BUG_REPOS entry that is not owner/name", () => {
    expect(() => parseRepoList("o/r,../etc")).toThrow('BUG_REPOS entries must be owner/name, got "../etc".');
  });

  it("REQ-TOOL-008: a repo argument cannot add path segments", () => {
    for (const bad of ["o/r/issues", "o", "o/r?x=1", "../r"]) expect(repoSchema.safeParse(bad).success).toBe(false);
    expect(repoSchema.safeParse("Khush-Kelowna/qa.radar_mcp").success).toBe(true);
  });
});
