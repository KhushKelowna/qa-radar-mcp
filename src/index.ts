#!/usr/bin/env node
/** stdio entry point, as started by Claude Code from .mcp.json. Logs go to stderr only. */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DEMO_BUG_FILE, GitHubIssues, loadBugFile } from "./bug-sources.js";
import { parseConfig } from "./lib/config.js";
import { RadarClient } from "./radar-client.js";
import { createServer } from "./server.js";

let config;
let bugFile;
try {
  config = parseConfig(process.env);
  const path = config.useDemoBugs ? DEMO_BUG_FILE : config.bugFile;
  bugFile = path ? loadBugFile(path) : null;
} catch (error) {
  console.error(`qa-radar-mcp: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const server = createServer(new RadarClient({ baseUrl: config.radarUrl, timeoutMs: config.timeoutMs }), {
  file: bugFile,
  repos: config.bugRepos,
  github: new GitHubIssues({ token: config.githubToken, timeoutMs: config.timeoutMs }),
});
await server.connect(new StdioServerTransport());
const bugSources = [...(bugFile ? [bugFile.name] : []), ...config.bugRepos].join(", ");
console.error(`qa-radar-mcp: reading ${config.radarUrl}; bugs from ${bugSources}`);
