/** Shapes of bug sources: the bug file (REQ-DUP-005) and GitHub issues (REQ-DUP-006). */
import { z } from "zod";
import type { Bug } from "./similarity.js";

export const bugFileSchema = z.object({
  source: z.string().min(1),
  bugs: z.array(
    z.object({
      id: z.union([z.string().min(1), z.number().int()]),
      title: z.string().min(1),
      body: z.string().nullable().optional(),
      state: z.enum(["open", "closed"]),
      url: z.string().url().nullable().optional(),
    }),
  ),
});

export const githubIssueSchema = z.object({
  number: z.number().int(),
  title: z.string(),
  body: z.string().nullable().optional(),
  state: z.enum(["open", "closed"]),
  html_url: z.string(),
  pull_request: z.unknown().optional(),
});

export const githubIssuesSchema = z.array(githubIssueSchema);

export const repoSchema = z
  .string()
  .regex(/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/, "A repository is owner/name, for example KhushKelowna/flaky-test-radar.");

/** Bugs from a parsed bug file. */
export function bugsFromFile(file: z.infer<typeof bugFileSchema>): Bug[] {
  return file.bugs.map((bug) => ({
    id: String(bug.id),
    title: bug.title,
    body: bug.body ?? null,
    state: bug.state,
    url: bug.url ?? null,
    source: file.source,
  }));
}

/** Bugs from one page of GitHub issues, without pull requests (REQ-DUP-006). */
export function bugsFromIssues(repo: string, issues: z.infer<typeof githubIssuesSchema>): Bug[] {
  return issues
    .filter((issue) => issue.pull_request === undefined)
    .map((issue) => ({
      id: `#${issue.number}`,
      title: issue.title,
      body: issue.body ?? null,
      state: issue.state,
      url: issue.html_url,
      source: repo,
    }));
}

/** Parses BUG_REPOS: comma-separated owner/name, blanks ignored. Throws on a bad entry. */
export function parseRepoList(value: string | undefined): string[] {
  if (!value) return [];
  const repos = value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  for (const repo of repos) {
    if (!repoSchema.safeParse(repo).success) {
      throw new Error(`BUG_REPOS entries must be owner/name, got "${repo}".`);
    }
  }
  return [...new Set(repos)];
}
