/**
 * Contract tests: a real MCP client talks to the server over an in-memory transport, so these
 * check what Claude actually sees (tool list, schemas, results), with a fake radar behind it.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { GitHubIssues } from "./bug-sources.js";
import type { Bug } from "./lib/similarity.js";
import { RadarClient, type Fetch } from "./radar-client.js";
import { createServer } from "./server.js";
import { projectTest, testDetail } from "./test/fixtures.js";

const PROJECT = { slug: "demo-shop", name: "Demo shop" };

const routes: Record<string, () => Response> = {
  "/api/projects": () => Response.json({ projects: [PROJECT, { slug: "api", name: "API" }] }),
  "/api/projects/demo-shop/tests": () =>
    Response.json({
      project: PROJECT,
      tests: [
        projectTest({ testId: "t1" }),
        projectTest({ testId: "t2", name: "new test", score: null, label: null }),
        projectTest({ testId: "t3", name: "saves card", score: 0.05, label: "Watch" }),
      ],
    }),
  "/api/projects/demo-shop/tests?branch=main": () =>
    Response.json({ project: PROJECT, tests: [projectTest({ testId: "t1" })] }),
  "/api/tests/t1": () => Response.json({ test: testDetail({ id: "t1" }) }),
  "/api/projects/broken/tests": () => Response.json({ unexpected: true }),
};

const fetch: Fetch = async (input) => {
  const route = routes[input.replace("http://radar.test", "")];
  return route ? route() : Response.json({ error: "Not found." }, { status: 404 });
};

const fileBugs: Bug[] = [
  {
    id: "BUG-1",
    title: "Checkout discount total never appears",
    body: 'Timeout 5000ms waiting for [data-testid="discount-total"] after applying a code.',
    state: "open",
    url: "https://bugs.example.com/1",
    source: "demo",
  },
  { id: "BUG-2", title: "Cart badge count wrong", body: "Badge shows a stale count.", state: "closed", url: null, source: "demo" },
  { id: "BUG-3", title: "Discount code case sensitive", body: "Uppercase codes rejected.", state: "closed", url: null, source: "demo" },
];

const githubFetch: Fetch = async (input) => {
  if (input.includes("/repos/o/limited/")) return new Response("{}", { status: 429 });
  return Response.json([
    {
      number: 9,
      title: "Discount total missing at checkout",
      body: "Timeout waiting for discount-total.",
      state: "open",
      html_url: "https://github.com/o/r/issues/9",
    },
  ]);
};

let client: Client | undefined;

async function connect(options: { repos?: string[]; withFile?: boolean } = {}): Promise<Client> {
  const github = new GitHubIssues({ fetch: githubFetch, timeoutMs: 1000, apiUrl: "http://gh.test" });
  const file = options.withFile === false ? null : { name: "demo", bugs: fileBugs };
  const server = createServer(new RadarClient({ baseUrl: "http://radar.test", timeoutMs: 1000, fetch }), {
    file,
    repos: options.repos ?? [],
    github,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  client = new Client({ name: "contract-test", version: "1.0.0" });
  await client.connect(clientTransport);
  return client;
}

afterEach(async () => {
  await client?.close();
  client = undefined;
});

function text(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const content = result.content as { type: string; text?: string }[];
  return content.map((item) => item.text ?? "").join("\n");
}

describe("MCP contract", () => {
  it("REQ-TOOL-006: lists the five read-only tools with input and output schemas", async () => {
    const { tools } = await (await connect()).listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "draft_bug_report",
      "find_similar_issues",
      "get_test_history",
      "list_flaky_tests",
      "list_projects",
    ]);
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: true, destructiveHint: false });
      expect(tool.description).toBeTruthy();
      expect(tool.outputSchema?.type).toBe("object");
    }
    const flaky = tools.find((tool) => tool.name === "list_flaky_tests");
    expect(flaky?.inputSchema.required).toEqual(["project"]);
  });

  it("REQ-TOOL-001: list_projects returns projects sorted by name", async () => {
    const result = await (await connect()).callTool({ name: "list_projects", arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ projects: [{ slug: "api", name: "API" }, PROJECT] });
    expect(text(result)).toBe("Projects (slug: name):\n- api: API\n- demo-shop: Demo shop");
  });

  it("REQ-TOOL-002: list_flaky_tests leaves out unscored tests and shows percentages", async () => {
    const result = await (await connect()).callTool({ name: "list_flaky_tests", arguments: { project: "demo-shop" } });
    expect(result.isError).toBeFalsy();
    const data = result.structuredContent as { matched: number; tests: { testId: string; scorePercent: number }[] };
    expect(data.tests.map((t) => [t.testId, t.scorePercent])).toEqual([
      ["t1", 34],
      ["t3", 5],
    ]);
    expect(data.matched).toBe(2);
    expect(result.structuredContent).toMatchObject({ unscoredLeftOut: 1 });
    expect(text(result)).toContain("1. 34% Flaky - web/checkout > applies discount code.");
  });

  it("REQ-TOOL-002: list_flaky_tests passes the branch and applies label and limit", async () => {
    const c = await connect();
    const onMain = await c.callTool({ name: "list_flaky_tests", arguments: { project: "demo-shop", branch: "main" } });
    expect(onMain.structuredContent).toMatchObject({ branch: "main", matched: 1 });

    const watch = await c.callTool({
      name: "list_flaky_tests",
      arguments: { project: "demo-shop", label: "Watch", limit: 1, includeUnscored: true },
    });
    expect((watch.structuredContent as { tests: { testId: string }[] }).tests.map((t) => t.testId)).toEqual(["t3"]);
  });

  it("REQ-TOOL-004: get_test_history returns the strip, flipped commits and latest failure", async () => {
    const result = await (await connect()).callTool({ name: "get_test_history", arguments: { testId: "t1" } });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      scorePercent: 34,
      label: "Flaky",
      strip: "PFSFPP",
      flips: [{ commitSha: "ccccccc3" }, { commitSha: "aaaaaaa1" }],
      latestFailure: { commitSha: "ccccccc3", runUrl: "https://ci.example.com/runs/4" },
    });
    expect(text(result)).toContain("Commits with both a pass and a fail, newest first:");
  });

  it("REQ-API-005: an unknown project is a tool error that points to list_projects", async () => {
    const result = await (await connect()).callTool({ name: "list_flaky_tests", arguments: { project: "nope" } });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe('The radar has no project "nope". Call list_projects to see valid slugs.');
  });

  it("REQ-API-003: a malformed radar answer is a tool error, and the server keeps working", async () => {
    const c = await connect();
    const broken = await c.callTool({ name: "list_flaky_tests", arguments: { project: "broken" } });
    expect(broken.isError).toBe(true);
    expect(text(broken)).toContain("did not have the expected shape");
    const next = await c.callTool({ name: "list_projects", arguments: {} });
    expect(next.isError).toBeFalsy();
  });

  it("REQ-TOOL-008: rejects a test ID that could change the endpoint", async () => {
    const result = await (await connect()).callTool({ name: "get_test_history", arguments: { testId: "../projects" } });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("A test ID is letters, digits, _ and -");
  });

  it("REQ-TOOL-008: rejects a limit outside 1 to 100", async () => {
    const result = await (await connect()).callTool({
      name: "list_flaky_tests",
      arguments: { project: "demo-shop", limit: 500 },
    });
    expect(result.isError).toBe(true);
  });

  it("REQ-DUP-001: find_similar_issues ranks the configured bugs with verdicts and shared terms", async () => {
    const result = await (await connect()).callTool({
      name: "find_similar_issues",
      arguments: { text: "Discount total does not appear at checkout: timeout waiting for discount-total" },
    });
    expect(result.isError).toBeFalsy();
    const data = result.structuredContent as { searched: number; sources: string[]; matches: { id: string; verdict: string; sharedTerms: string[] }[] };
    expect(data.searched).toBe(3);
    expect(data.sources).toEqual(["demo"]);
    expect(data.matches[0]).toMatchObject({ id: "BUG-1", verdict: "likely duplicate", url: "https://bugs.example.com/1" });
    expect(data.matches[0]?.sharedTerms).toContain("discount total");
    expect(text(result)).toMatch(/^Searched 3 bugs in demo\. \d similar:/);
  });

  it("REQ-DUP-001: find_similar_issues filters by state", async () => {
    const result = await (await connect()).callTool({
      name: "find_similar_issues",
      arguments: { text: "Cart badge count wrong", state: "open" },
    });
    expect(result.structuredContent).toMatchObject({ searched: 1, matches: [] });
    expect(text(result)).toContain("No similar bug found");
  });

  it("REQ-DUP-005: find_similar_issues searches configured repositories, or only the repo asked for", async () => {
    const c = await connect({ repos: ["o/r"] });
    const all = await c.callTool({ name: "find_similar_issues", arguments: { text: "discount total missing" } });
    expect(all.structuredContent).toMatchObject({ searched: 4, sources: ["demo", "o/r"] });
    const one = await c.callTool({ name: "find_similar_issues", arguments: { text: "discount total missing", repo: "o/other" } });
    expect(one.structuredContent).toMatchObject({ searched: 1, sources: ["o/other"], matches: [{ id: "#9" }] });
  });

  it("REQ-DUP-006: a GitHub rate limit is a tool error that suggests GITHUB_TOKEN", async () => {
    const result = await (await connect()).callTool({
      name: "find_similar_issues",
      arguments: { text: "discount total missing", repo: "o/limited" },
    });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("GITHUB_TOKEN");
  });

  it("REQ-TOOL-008: find_similar_issues rejects a repo that is not owner/name", async () => {
    const result = await (await connect()).callTool({
      name: "find_similar_issues",
      arguments: { text: "discount total missing", repo: "o/r/../../x" },
    });
    expect(result.isError).toBe(true);
  });

  it("REQ-BUG-001: draft_bug_report drafts a report and lists possible duplicates", async () => {
    const result = await (await connect()).callTool({ name: "draft_bug_report", arguments: { testId: "t1" } });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      title: "Flaky test: web/checkout > applies discount code (34% flaky)",
      labels: ["flaky-test", "web"],
      duplicateSearchError: null,
    });
    const duplicates = (result.structuredContent as { possibleDuplicates: { id: string; verdict: string }[] }).possibleDuplicates;
    expect(duplicates[0]).toMatchObject({ id: "BUG-1", verdict: "likely duplicate" });
    const body = text(result);
    expect(body).toContain("## Possible duplicates");
    expect(body).toContain("[BUG-1 Checkout discount total never appears](https://bugs.example.com/1)");
    expect(body.endsWith("This is a draft. Nothing was filed.")).toBe(true);
  });

  it("REQ-BUG-002: draft_bug_report still drafts when the duplicate search fails", async () => {
    const result = await (await connect({ repos: ["o/limited"], withFile: false })).callTool({
      name: "draft_bug_report",
      arguments: { testId: "t1" },
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ possibleDuplicates: [] });
    expect((result.structuredContent as { duplicateSearchError: string }).duplicateSearchError).toContain("rate limit");
    expect(text(result)).toContain("The duplicate search failed:");
  });

  it("REQ-API-005: draft_bug_report on an unknown test is a tool error", async () => {
    const result = await (await connect()).callTool({ name: "draft_bug_report", arguments: { testId: "nope" } });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("Call list_flaky_tests");
  });

  it("REQ-CC-004: offers the triage_flaky_test prompt with the project and branch", async () => {
    const c = await connect();
    const { prompts } = await c.listPrompts();
    expect(prompts.map((p) => p.name)).toEqual(["triage_flaky_test"]);
    expect(prompts[0]?.arguments).toEqual([
      expect.objectContaining({ name: "project", required: true }),
      expect.objectContaining({ name: "branch", required: false }),
    ]);
    const prompt = await c.getPrompt({ name: "triage_flaky_test", arguments: { project: "demo-shop", branch: "main" } });
    const message = prompt.messages[0]?.content;
    expect(message?.type === "text" ? message.text : "").toContain("project demo-shop on branch main");
  });
});
