/**
 * Where existing bugs come from (REQ-DUP-005 to 009): GitHub issues, read-only, and a bug file.
 * The only code that talks to GitHub.
 */
import { readFileSync } from "node:fs";
import { bugFileSchema, bugsFromFile, bugsFromIssues, githubIssuesSchema } from "./lib/bug-schemas.js";
import type { Bug } from "./lib/similarity.js";
import type { Fetch } from "./radar-client.js";

export class BugSourceError extends Error {}

export const DEMO_BUG_FILE = new URL("../data/demo-bugs.json", import.meta.url);

const PER_PAGE = 100;
const MAX_PAGES = 3;
const CACHE_MS = 5 * 60 * 1000;

/** Reads and validates a bug file. Throws a start-up error (REQ-DUP-009). */
export function loadBugFile(path: string | URL): { name: string; bugs: Bug[] } {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    throw new Error(`Could not read the bug file ${String(path)}: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(`The bug file ${String(path)} is not valid JSON.`);
  }
  const parsed = bugFileSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`The bug file ${String(path)} does not match the expected shape: ${parsed.error.issues[0]?.message ?? ""}`);
  }
  return { name: parsed.data.source, bugs: bugsFromFile(parsed.data) };
}

export interface GitHubIssuesOptions {
  token?: string;
  timeoutMs: number;
  fetch?: Fetch;
  now?: () => number;
  apiUrl?: string;
}

/** Reads issues with GitHub's REST API. Never writes (REQ-DUP-008). */
export class GitHubIssues {
  private readonly fetch: Fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, { at: number; bugs: Bug[] }>();

  constructor(private readonly options: GitHubIssuesOptions) {
    this.fetch = options.fetch ?? globalThis.fetch;
    this.now = options.now ?? Date.now;
  }

  async list(repo: string): Promise<Bug[]> {
    const cached = this.cache.get(repo);
    if (cached && this.now() - cached.at < CACHE_MS) return cached.bugs;

    const bugs: Bug[] = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const issues = await this.page(repo, page);
      bugs.push(...bugsFromIssues(repo, issues));
      if (issues.length < PER_PAGE) break;
    }
    this.cache.set(repo, { at: this.now(), bugs });
    return bugs;
  }

  private async page(repo: string, page: number) {
    const base = this.options.apiUrl ?? "https://api.github.com";
    const url = `${base}/repos/${repo}/issues?state=all&sort=updated&direction=desc&per_page=${PER_PAGE}&page=${page}`;
    const headers: Record<string, string> = {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "qa-radar-mcp",
    };
    if (this.options.token) headers.authorization = `Bearer ${this.options.token}`;

    let response: Response;
    try {
      response = await this.fetch(url, { headers, signal: AbortSignal.timeout(this.options.timeoutMs) });
    } catch (error) {
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
        throw new BugSourceError(`GitHub did not answer within ${this.options.timeoutMs} ms.`);
      }
      throw new BugSourceError(`Could not reach GitHub: ${error instanceof Error ? error.message : String(error)}`);
    }

    if (response.status === 404) {
      throw new BugSourceError(`GitHub has no public repository ${repo}, or its issues are turned off.`);
    }
    const rateLimited =
      response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0");
    if (rateLimited) {
      throw new BugSourceError(
        "GitHub's rate limit was reached. Try again later, or set GITHUB_TOKEN (a token with no scopes is enough for public repositories).",
      );
    }
    if (!response.ok) {
      throw new BugSourceError(`GitHub answered the issue list for ${repo} with HTTP ${response.status}.`);
    }
    const parsed = githubIssuesSchema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) {
      throw new BugSourceError(`GitHub's issue list for ${repo} did not have the expected shape.`);
    }
    return parsed.data;
  }
}

export interface BugSearchSources {
  /** Bugs from BUG_FILE or the demo file, with the name to show for them. */
  file: { name: string; bugs: Bug[] } | null;
  repos: string[];
  github: GitHubIssues;
}

/** Collects the bugs to search: one repository if asked, otherwise every configured source. */
export async function collectBugs(
  sources: BugSearchSources,
  repo: string | undefined,
): Promise<{ bugs: Bug[]; sources: string[] }> {
  if (repo) return { bugs: await sources.github.list(repo), sources: [repo] };
  const bugs: Bug[] = [];
  const names: string[] = [];
  if (sources.file) {
    bugs.push(...sources.file.bugs);
    names.push(sources.file.name);
  }
  for (const configured of sources.repos) {
    bugs.push(...(await sources.github.list(configured)));
    names.push(configured);
  }
  return { bugs, sources: names };
}
