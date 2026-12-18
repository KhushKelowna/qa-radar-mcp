#!/usr/bin/env node
/** stdio entry point, as started by Claude Code from .mcp.json. Logs go to stderr only. */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { parseConfig } from "./lib/config.js";
import { RadarClient } from "./radar-client.js";
import { createServer } from "./server.js";

let config;
try {
  config = parseConfig(process.env);
} catch (error) {
  console.error(`qa-radar-mcp: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const server = createServer(new RadarClient({ baseUrl: config.radarUrl, timeoutMs: config.timeoutMs }));
await server.connect(new StdioServerTransport());
console.error(`qa-radar-mcp: reading ${config.radarUrl}`);
