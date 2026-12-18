/** Tool argument schemas (REQ-TOOL-008). */
import { z } from "zod";
import { LABELS } from "./format.js";

export const projectSlugSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "A project slug is lowercase letters, digits and hyphens.")
  .describe("Project slug, for example demo-shop. Call list_projects to see them.");

export const testIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, "A test ID is letters, digits, _ and -, at most 64 characters.")
  .describe("Test ID from list_flaky_tests.");

export const labelSchema = z.enum(LABELS);
