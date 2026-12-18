/**
 * Contract tests: a real MCP client talks to the server over an in-memory transport, so these
 * check what Claude actually sees (tool list, schemas, results), with a fake radar behind it.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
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

let client: Client | undefined;

async function connect(): Promise<Client> {
  const server = createServer(new RadarClient({ baseUrl: "http://radar.test", timeoutMs: 1000, fetch }));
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
  it("REQ-TOOL-006: lists the three read-only tools with input and output schemas", async () => {
    const { tools } = await (await connect()).listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(["get_test_history", "list_flaky_tests", "list_projects"]);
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
});
