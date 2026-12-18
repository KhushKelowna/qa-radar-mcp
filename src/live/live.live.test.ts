/**
 * REQ-CI-003: read-only checks against the live radar and real GitHub, through the built server.
 * They check rules that hold for any data, because the demo data changes every day.
 */
import { execFileSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

const RADAR_URL = process.env.RADAR_URL || "https://flaky-test-radar.vercel.app";
const BUG_REPO = "KhushKelowna/flaky-test-radar-e2e";

let client: Client;

beforeAll(async () => {
  execFileSync("npx", ["tsc", "-p", "tsconfig.build.json"], { stdio: "inherit" });
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
  client = new Client({ name: "live-test", version: "1.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["dist/index.js"],
      env: { ...env, RADAR_URL, BUG_REPOS: "", BUG_FILE: "" },
    }),
  );
});

afterAll(async () => {
  await client.close();
});

async function call<T>(name: string, args: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { text?: string }[]).map((c) => c.text ?? "").join("\n");
  expect(result.isError, `${name} failed: ${text}`).toBeFalsy();
  return schema.parse(result.structuredContent);
}

const projects = z.object({ projects: z.array(z.object({ slug: z.string(), name: z.string() })) });
const flaky = z.object({
  tests: z.array(z.object({ testId: z.string(), scorePercent: z.number().nullable(), label: z.string().nullable() })),
});
const history = z.object({ scorePercent: z.number().nullable(), label: z.string().nullable(), strip: z.string() });

function expectedLabel(percent: number): string {
  if (percent >= 10) return "Flaky";
  if (percent >= 1) return "Watch";
  return "Stable";
}

describe("live radar", () => {
  let slug = "";
  let testIds: string[] = [];

  it("REQ-CI-003: lists the live projects", async () => {
    const result = await call("list_projects", {}, projects);
    expect(result.projects.length).toBeGreaterThan(0);
    slug = result.projects.find((p) => p.slug === "demo-shop")?.slug ?? result.projects[0]?.slug ?? "";
  });

  it("REQ-CI-003: lists tests flakiest first with labels that match their scores (REQ-SCORE-008)", async () => {
    const result = await call("list_flaky_tests", { project: slug, limit: 100, includeUnscored: true }, flaky);
    const scored = result.tests.filter((t) => t.scorePercent !== null);
    for (const test of scored) {
      expect(test.scorePercent).toBeGreaterThanOrEqual(0);
      expect(test.scorePercent).toBeLessThanOrEqual(100);
      expect(test.label).toBe(expectedLabel(test.scorePercent ?? 0));
    }
    const percents = scored.map((t) => t.scorePercent ?? 0);
    expect(percents).toEqual([...percents].sort((a, b) => b - a));
    testIds = result.tests.slice(0, 3).map((t) => t.testId);
  });

  it("REQ-CI-003: reads test histories as P, F and S strips", async () => {
    for (const testId of testIds) {
      const result = await call("get_test_history", { testId }, history);
      expect(result.strip).toMatch(/^[PFS]{0,50}$/);
      if (result.scorePercent !== null) expect(result.label).toBe(expectedLabel(result.scorePercent));
    }
  });

  it("REQ-CI-003: drafts a bug report for a live test", async () => {
    const draft = await call(
      "draft_bug_report",
      { testId: testIds[0] },
      z.object({ title: z.string(), body: z.string(), duplicateSearchError: z.string().nullable() }),
    );
    expect(draft.title).toMatch(/^Flaky test: /);
    expect(draft.body).toContain("## Summary");
    expect(draft.duplicateSearchError).toBeNull();
  });
});

describe("live GitHub", () => {
  it("REQ-CI-003: searches a real repository's issues", async () => {
    const result = await call(
      "find_similar_issues",
      { text: "The app renamed a data-testid and the smoke test broke", repo: BUG_REPO },
      z.object({ searched: z.number(), sources: z.array(z.string()) }),
    );
    expect(result.sources).toEqual([BUG_REPO]);
    expect(result.searched).toBeGreaterThan(0);
  });
});
