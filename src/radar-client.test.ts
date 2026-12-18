import { describe, expect, it } from "vitest";
import { RadarClient, RadarError, type Fetch } from "./radar-client.js";
import { projectTest, testDetail } from "./test/fixtures.js";

function fakeFetch(routes: Record<string, () => Response>, calls: string[] = []): Fetch {
  return async (input) => {
    calls.push(input);
    const path = input.replace("http://radar.test", "");
    const route = routes[path];
    return route ? route() : Response.json({ error: "Not found." }, { status: 404 });
  };
}

function client(fetch: Fetch, timeoutMs = 1000): RadarClient {
  return new RadarClient({ baseUrl: "http://radar.test", timeoutMs, fetch });
}

describe("RadarClient", () => {
  it("REQ-TOOL-001: lists projects sorted by name", async () => {
    const fetch = fakeFetch({
      "/api/projects": () =>
        Response.json({ projects: [{ slug: "web", name: "Web" }, { slug: "app", name: "App" }] }),
    });
    expect(await client(fetch).listProjects()).toEqual([
      { slug: "app", name: "App" },
      { slug: "web", name: "Web" },
    ]);
  });

  it("REQ-API-002: reads a project's tests with the branch as a query parameter", async () => {
    const calls: string[] = [];
    const fetch = fakeFetch(
      {
        "/api/projects/demo-shop/tests?branch=feature%2Fpay%20now": () =>
          Response.json({ project: { slug: "demo-shop", name: "Demo shop" }, tests: [projectTest()] }),
      },
      calls,
    );
    const result = await client(fetch).projectTests("demo-shop", "feature/pay now");
    expect(result.tests).toHaveLength(1);
    expect(calls).toEqual(["http://radar.test/api/projects/demo-shop/tests?branch=feature%2Fpay%20now"]);
  });

  it("REQ-API-006: encodes path parameters", async () => {
    const calls: string[] = [];
    await client(fakeFetch({}, calls))
      .testDetail("../projects")
      .catch(() => undefined);
    expect(calls).toEqual(["http://radar.test/api/tests/..%2Fprojects"]);
  });

  it("REQ-API-002: reads a test's detail", async () => {
    const fetch = fakeFetch({ "/api/tests/t1": () => Response.json({ test: testDetail() }) });
    expect((await client(fetch).testDetail("t1")).name).toBe("applies discount code");
  });

  it("REQ-API-005: turns a 404 into an error that says which tool lists valid values", async () => {
    await expect(client(fakeFetch({})).projectTests("nope")).rejects.toThrow(
      new RadarError('The radar has no project "nope". Call list_projects to see valid slugs.'),
    );
    await expect(client(fakeFetch({})).testDetail("nope")).rejects.toThrow(/Call list_flaky_tests/);
  });

  it("REQ-API-003: rejects a response with an unexpected shape and names the endpoint", async () => {
    const fetch = fakeFetch({ "/api/projects": () => Response.json({ items: [] }) });
    await expect(client(fetch).listProjects()).rejects.toThrow(
      "The radar's answer to GET /api/projects did not have the expected shape.",
    );
  });

  it("REQ-API-003: rejects a body that is not JSON", async () => {
    const fetch = fakeFetch({ "/api/projects": () => new Response("<html>", { status: 200 }) });
    await expect(client(fetch).listProjects()).rejects.toThrow(/did not have the expected shape/);
  });

  it("REQ-API-003: reports a server error with the radar's message", async () => {
    const fetch = fakeFetch({ "/api/projects": () => Response.json({ error: "Database down." }, { status: 500 }) });
    await expect(client(fetch).listProjects()).rejects.toThrow(
      "The radar answered GET /api/projects with HTTP 500. It said: Database down.",
    );
  });

  it("REQ-API-004: times out a slow request", async () => {
    const slow: Fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    await expect(client(slow, 20).listProjects()).rejects.toThrow(
      "The radar did not answer GET /api/projects within 20 ms.",
    );
  });

  it("REQ-API-003: reports a network failure", async () => {
    const down: Fetch = async () => {
      throw new TypeError("fetch failed", { cause: new Error("ECONNREFUSED") });
    };
    await expect(client(down).listProjects()).rejects.toThrow(
      "Could not reach the radar at http://radar.test: fetch failed (ECONNREFUSED)",
    );
  });
});
