import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BugSourceError, collectBugs, DEMO_BUG_FILE, GitHubIssues, loadBugFile } from "./bug-sources.js";
import type { Fetch } from "./radar-client.js";

function issue(number: number, extra: Record<string, unknown> = {}) {
  return { number, title: `Issue ${number}`, body: "Body", state: "open", html_url: `https://github.com/o/r/issues/${number}`, ...extra };
}

function github(fetch: Fetch, now = () => 0, token?: string): GitHubIssues {
  return new GitHubIssues({ fetch, now, timeoutMs: 1000, token, apiUrl: "http://gh.test" });
}

describe("loadBugFile", () => {
  it("REQ-DUP-005: loads the bundled demo bugs", () => {
    const { name, bugs } = loadBugFile(DEMO_BUG_FILE);
    expect(bugs.length).toBeGreaterThanOrEqual(10);
    expect(name).toContain("synthetic");
  });

  it("REQ-DUP-009: a missing, broken or invalid file is a clear start-up error", () => {
    const dir = mkdtempSync(join(tmpdir(), "bugs-"));
    expect(() => loadBugFile(join(dir, "nope.json"))).toThrow(/Could not read the bug file/);
    writeFileSync(join(dir, "broken.json"), "{");
    expect(() => loadBugFile(join(dir, "broken.json"))).toThrow(/is not valid JSON/);
    writeFileSync(join(dir, "wrong.json"), JSON.stringify({ source: "x", bugs: [{ id: 1 }] }));
    expect(() => loadBugFile(join(dir, "wrong.json"))).toThrow(/does not match the expected shape/);
  });
});

describe("GitHubIssues", () => {
  it("REQ-DUP-006: reads up to 3 pages, newest updated first, and leaves out pull requests", async () => {
    const calls: string[] = [];
    const fetch: Fetch = async (input) => {
      calls.push(input);
      const page = Number(new URL(input).searchParams.get("page"));
      const items = Array.from({ length: 100 }, (_, i) => issue(page * 1000 + i, i === 0 ? { pull_request: {} } : {}));
      return Response.json(items);
    };
    const bugs = await github(fetch).list("o/r");
    expect(calls).toHaveLength(3);
    expect(calls[0]).toBe("http://gh.test/repos/o/r/issues?state=all&sort=updated&direction=desc&per_page=100&page=1");
    expect(bugs).toHaveLength(297);
    expect(bugs[0]).toEqual({ id: "#1001", title: "Issue 1001", body: "Body", state: "open", url: "https://github.com/o/r/issues/1001", source: "o/r" });
  });

  it("REQ-DUP-006: stops at a short page", async () => {
    const calls: string[] = [];
    const bugs = await github(async (input) => {
      calls.push(input);
      return Response.json([issue(1), issue(2)]);
    }).list("o/r");
    expect(calls).toHaveLength(1);
    expect(bugs).toHaveLength(2);
  });

  it("REQ-DUP-006: sends GITHUB_TOKEN when set, and no authorization header otherwise", async () => {
    const seen: (string | null)[] = [];
    const fetch: Fetch = async (_input, init) => {
      seen.push(new Headers(init?.headers).get("authorization"));
      return Response.json([]);
    };
    await github(fetch, () => 0, "abc123").list("o/r");
    await github(fetch).list("o/r");
    expect(seen).toEqual(["Bearer abc123", null]);
  });

  it("REQ-DUP-007: caches a repository's issues for 5 minutes", async () => {
    let calls = 0;
    let now = 0;
    const client = github(async () => {
      calls += 1;
      return Response.json([issue(1)]);
    }, () => now);
    await client.list("o/r");
    now = 4 * 60 * 1000;
    await client.list("o/r");
    expect(calls).toBe(1);
    now = 5 * 60 * 1000 + 1;
    await client.list("o/r");
    expect(calls).toBe(2);
  });

  it("REQ-DUP-006: a rate limit answer suggests GITHUB_TOKEN", async () => {
    const limited = github(async () => new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0" } }));
    await expect(limited.list("o/r")).rejects.toThrow(/set GITHUB_TOKEN/);
    const tooMany = github(async () => new Response("{}", { status: 429 }));
    await expect(tooMany.list("o/r")).rejects.toThrow(BugSourceError);
  });

  it("REQ-DUP-006: an unknown repository and a malformed answer are clear errors", async () => {
    await expect(github(async () => new Response("{}", { status: 404 })).list("o/r")).rejects.toThrow(
      "GitHub has no public repository o/r, or its issues are turned off.",
    );
    await expect(github(async () => Response.json({ message: "hi" })).list("o/r")).rejects.toThrow(
      /did not have the expected shape/,
    );
  });

  it("REQ-DUP-008: only ever sends GET requests", async () => {
    const methods: string[] = [];
    await github(async (_input, init) => {
      methods.push(init?.method ?? "GET");
      return Response.json([]);
    }).list("o/r");
    expect(methods).toEqual(["GET"]);
  });
});

describe("collectBugs", () => {
  const file = { name: "demo", bugs: [{ id: "D-1", title: "Demo", body: null, state: "open" as const, url: null, source: "demo" }] };
  const gh = github(async (input) => Response.json([issue(new URL(input).pathname.includes("/a/") ? 1 : 2)]));

  it("REQ-DUP-005: searches the file and every configured repository", async () => {
    const result = await collectBugs({ file, repos: ["o/a", "o/b"], github: gh }, undefined);
    expect(result.sources).toEqual(["demo", "o/a", "o/b"]);
    expect(result.bugs.map((b) => b.id)).toEqual(["D-1", "#1", "#2"]);
  });

  it("REQ-DUP-005: a repo argument searches only that repository", async () => {
    const result = await collectBugs({ file, repos: ["o/a"], github: gh }, "o/b");
    expect(result.sources).toEqual(["o/b"]);
    expect(result.bugs.map((b) => b.id)).toEqual(["#2"]);
  });
});
