/**
 * The only code that talks to the radar. Read-only (REQ-API-002); every response is validated
 * (REQ-API-003). Errors are RadarError with a message written for the model to act on.
 */
import type { z } from "zod";
import {
  errorResponseSchema,
  projectsResponseSchema,
  projectTestsResponseSchema,
  testDetailResponseSchema,
  type Project,
  type ProjectTests,
  type TestDetail,
} from "./lib/radar-schemas.js";

export class RadarError extends Error {}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface RadarClientOptions {
  baseUrl: string;
  timeoutMs: number;
  fetch?: Fetch;
}

export class RadarClient {
  private readonly fetch: Fetch;

  constructor(private readonly options: RadarClientOptions) {
    this.fetch = options.fetch ?? globalThis.fetch;
  }

  async listProjects(): Promise<Project[]> {
    const body = await this.get("/api/projects", projectsResponseSchema, "project list");
    return [...body.projects].sort((a, b) => a.name.localeCompare(b.name));
  }

  async projectTests(slug: string, branch?: string): Promise<ProjectTests> {
    const query = branch ? `?branch=${encodeURIComponent(branch)}` : "";
    return this.get(
      `/api/projects/${encodeURIComponent(slug)}/tests${query}`,
      projectTestsResponseSchema,
      `project "${slug}". Call list_projects to see valid slugs`,
    );
  }

  async testDetail(testId: string): Promise<TestDetail> {
    const body = await this.get(
      `/api/tests/${encodeURIComponent(testId)}`,
      testDetailResponseSchema,
      `test "${testId}". Call list_flaky_tests to see test IDs`,
    );
    return body.test;
  }

  private async get<S extends z.ZodType>(path: string, schema: S, notFound: string): Promise<z.infer<S>> {
    const url = `${this.options.baseUrl}${path}`;
    let response: Response;
    try {
      response = await this.fetch(url, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
    } catch (error) {
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
        throw new RadarError(`The radar did not answer GET ${path} within ${this.options.timeoutMs} ms.`);
      }
      throw new RadarError(`Could not reach the radar at ${this.options.baseUrl}: ${describe(error)}`);
    }

    const body: unknown = await response.json().catch(() => undefined);
    if (response.status === 404) {
      throw new RadarError(`The radar has no ${notFound}.`);
    }
    if (!response.ok) {
      const detail = errorResponseSchema.safeParse(body);
      const reason = detail.success ? ` It said: ${detail.data.error}` : "";
      throw new RadarError(`The radar answered GET ${path} with HTTP ${response.status}.${reason}`);
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      throw new RadarError(`The radar's answer to GET ${path} did not have the expected shape.`);
    }
    return parsed.data;
  }
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    const cause = error.cause instanceof Error ? ` (${error.cause.message})` : "";
    return `${error.message}${cause}`;
  }
  return String(error);
}
