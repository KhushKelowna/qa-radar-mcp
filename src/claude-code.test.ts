/**
 * Keeps the Claude Code setup in sync with the server (REQ-CC-001 to 003): the .mcp.json command
 * starts, the allowed tools exist and are read-only, and the skill only names real tools.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { TRIAGE_TOOLS } from "./lib/triage.js";

const mcpJson = z
  .object({
    mcpServers: z.record(
      z.string(),
      z.object({ type: z.literal("stdio"), command: z.string(), args: z.array(z.string()), env: z.record(z.string(), z.string()) }),
    ),
  })
  .parse(JSON.parse(readFileSync(".mcp.json", "utf8")));

const settings = z
  .object({ enabledMcpjsonServers: z.array(z.string()), permissions: z.object({ allow: z.array(z.string()) }) })
  .parse(JSON.parse(readFileSync(".claude/settings.json", "utf8")));

const skill = readFileSync(".claude/skills/triage-flaky-test/SKILL.md", "utf8");

let client: Client;
let tools: Tool[];

beforeAll(async () => {
  execFileSync("npx", ["tsc", "-p", "tsconfig.build.json"], { stdio: "inherit" });
  const server = mcpJson.mcpServers["qa-radar"];
  if (!server) throw new Error(".mcp.json has no qa-radar server");
  // A radar that refuses connections: listing tools must not need the network.
  client = new Client({ name: "claude-code-test", version: "1.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: server.command === "node" ? process.execPath : server.command,
      args: server.args,
      env: { PATH: process.env.PATH ?? "", RADAR_URL: "http://127.0.0.1:9", ...server.env },
    }),
  );
  tools = (await client.listTools()).tools;
});

afterAll(async () => {
  await client.close();
});

describe("Claude Code setup", () => {
  it("REQ-CC-001: .mcp.json starts the qa-radar server over stdio", () => {
    expect(Object.keys(mcpJson.mcpServers)).toEqual(["qa-radar"]);
    expect(tools.length).toBeGreaterThan(0);
  });

  it("REQ-CC-002: settings enable the server and allow only existing read-only tools", () => {
    expect(settings.enabledMcpjsonServers).toEqual(["qa-radar"]);
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    for (const rule of settings.permissions.allow) {
      const name = rule.replace(/^mcp__qa-radar__/, "");
      expect(rule).toBe(`mcp__qa-radar__${name}`);
      expect(byName.get(name)?.annotations?.readOnlyHint, rule).toBe(true);
    }
    expect(settings.permissions.allow).toHaveLength(tools.length);
  });

  it("REQ-CC-003: the skill has a name and a description", () => {
    const frontMatter = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(skill);
    expect(frontMatter?.[1]).toBe("triage-flaky-test");
    expect(frontMatter?.[2]?.length).toBeGreaterThan(40);
  });

  it("REQ-CC-003: every tool the skill names exists, and it covers the triage steps", () => {
    const names = new Set(tools.map((tool) => tool.name));
    const mentioned = [...skill.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((m) => m[1]);
    expect(mentioned.length).toBeGreaterThan(0);
    for (const name of mentioned) expect(names, `${name} in SKILL.md`).toContain(name);
    for (const step of TRIAGE_TOOLS) expect(mentioned).toContain(step);
  });

  it("REQ-CC-003: the skill says never to file a bug", () => {
    expect(skill).toContain("Never file, edit or comment on an issue.");
  });
});
