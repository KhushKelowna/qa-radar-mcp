/** Server configuration from environment variables (REQ-API-001, REQ-API-004, REQ-DUP-005). */
import { parseRepoList } from "./bug-schemas.js";

export const DEFAULT_RADAR_URL = "https://flaky-test-radar.vercel.app";
const DEFAULT_TIMEOUT_MS = 10_000;

export interface Config {
  radarUrl: string;
  timeoutMs: number;
  bugRepos: string[];
  /** Path of a bug file. Undefined with no BUG_REPOS means the bundled demo bugs. */
  bugFile: string | undefined;
  useDemoBugs: boolean;
  githubToken: string | undefined;
}

export function parseConfig(env: Record<string, string | undefined>): Config {
  const bugRepos = parseRepoList(env.BUG_REPOS);
  const bugFile = env.BUG_FILE || undefined;
  return {
    radarUrl: parseRadarUrl(env.RADAR_URL),
    timeoutMs: parseTimeout(env.RADAR_TIMEOUT_MS),
    bugRepos,
    bugFile,
    useDemoBugs: bugRepos.length === 0 && bugFile === undefined,
    githubToken: env.GITHUB_TOKEN || undefined,
  };
}

function parseRadarUrl(value: string | undefined): string {
  if (!value) return DEFAULT_RADAR_URL;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`RADAR_URL must be an http or https URL, got "${value}".`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`RADAR_URL must be an http or https URL, got "${value}".`);
  }
  return value.replace(/\/+$/, "");
}

function parseTimeout(value: string | undefined): number {
  if (!value) return DEFAULT_TIMEOUT_MS;
  const timeout = Number(value);
  if (!Number.isInteger(timeout) || timeout <= 0) {
    throw new Error(`RADAR_TIMEOUT_MS must be a positive whole number of milliseconds, got "${value}".`);
  }
  return timeout;
}
