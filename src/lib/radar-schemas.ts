/**
 * Shapes of the radar's public read API (REQ-MOB-005 to 007 in flaky-test-radar/specs/04-mobile.md).
 * Every response is parsed with these before use (REQ-API-003).
 */
import { z } from "zod";

export const projectSchema = z.object({
  slug: z.string(),
  name: z.string(),
});

export const projectsResponseSchema = z.object({
  projects: z.array(projectSchema),
});

export const projectTestSchema = z.object({
  testId: z.string(),
  suite: z.string(),
  name: z.string(),
  score: z.number().nullable(),
  countedResults: z.number().int(),
  repeatedCommits: z.number().int(),
  flippedCommits: z.number().int(),
  label: z.string().nullable(),
  lastFailureAt: z.string().nullable(),
});

export const projectTestsResponseSchema = z.object({
  project: projectSchema,
  tests: z.array(projectTestSchema),
});

export const historyEntrySchema = z.object({
  resultId: z.string(),
  status: z.string(),
  durationMs: z.number().nullable().optional(),
  commitSha: z.string(),
  branch: z.string(),
  runUrl: z.string().nullable().optional(),
  startedAt: z.string(),
});

export const testDetailResponseSchema = z.object({
  test: z.object({
    id: z.string(),
    suite: z.string(),
    name: z.string(),
    project: projectSchema,
    score: z.object({
      score: z.number().nullable(),
      countedResults: z.number().int(),
      repeatedCommits: z.number().int(),
      flippedCommits: z.number().int(),
      label: z.string().nullable(),
    }),
    history: z.array(historyEntrySchema),
    latestFailure: z
      .object({
        message: z.string().nullable(),
        runUrl: z.string().nullable(),
        startedAt: z.string(),
        commitSha: z.string(),
      })
      .nullable(),
  }),
});

export const errorResponseSchema = z.object({ error: z.string() });

export type Project = z.infer<typeof projectSchema>;
export type ProjectTest = z.infer<typeof projectTestSchema>;
export type ProjectTests = z.infer<typeof projectTestsResponseSchema>;
export type HistoryEntry = z.infer<typeof historyEntrySchema>;
export type TestDetail = z.infer<typeof testDetailResponseSchema>["test"];
