/**
 * REQ-CI-002: start the built server as a child process over stdio, as Claude Code does,
 * and call a tool against a local fake radar.
 */
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let radar: Server;
let radarUrl: string;

beforeAll(async () => {
  execFileSync("npx", ["tsc", "-p", "tsconfig.build.json"], { stdio: "inherit" });
  radar = createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    if (request.url === "/api/projects") {
      response.end(JSON.stringify({ projects: [{ slug: "demo-shop", name: "Demo shop" }] }));
    } else {
      response.statusCode = 404;
      response.end(JSON.stringify({ error: "Not found." }));
    }
  });
  await new Promise<void>((resolve) => radar.listen(0, "127.0.0.1", resolve));
  radarUrl = `http://127.0.0.1:${(radar.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => radar.close(resolve));
});

async function start(env: Record<string, string>): Promise<Client> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["dist/index.js"],
    env: { PATH: process.env.PATH ?? "", ...env },
    stderr: "pipe",
  });
  const client = new Client({ name: "stdio-test", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

describe("stdio server", () => {
  it("REQ-CI-002: answers a tool call over stdio", async () => {
    const client = await start({ RADAR_URL: radarUrl });
    try {
      const result = await client.callTool({ name: "list_projects", arguments: {} });
      expect(result.structuredContent).toEqual({ projects: [{ slug: "demo-shop", name: "Demo shop" }] });
    } finally {
      await client.close();
    }
  });

  it("REQ-DUP-005: searches the bundled demo bugs when no bug source is set", async () => {
    const client = await start({ RADAR_URL: radarUrl });
    try {
      const result = await client.callTool({
        name: "find_similar_issues",
        arguments: { text: "Token refresh fails with ECONNRESET" },
      });
      expect(result.structuredContent).toMatchObject({ sources: [expect.stringContaining("synthetic")] });
      expect((result.structuredContent as { matches: { id: string }[] }).matches[0]?.id).toBe("DEMO-107");
    } finally {
      await client.close();
    }
  });

  function startupError(env: Record<string, string>): string {
    try {
      execFileSync(process.execPath, ["dist/index.js"], {
        env: { PATH: process.env.PATH ?? "", ...env },
        stdio: ["ignore", "ignore", "pipe"],
      });
    } catch (error) {
      return String((error as { stderr?: Buffer }).stderr);
    }
    return "";
  }

  it("REQ-API-001: refuses to start with a bad RADAR_URL", () => {
    expect(startupError({ RADAR_URL: "ftp://radar" })).toContain("RADAR_URL must be an http or https URL");
  });

  it("REQ-DUP-009: refuses to start with a missing BUG_FILE", () => {
    expect(startupError({ BUG_FILE: "/nonexistent/bugs.json" })).toContain("Could not read the bug file");
  });
});
