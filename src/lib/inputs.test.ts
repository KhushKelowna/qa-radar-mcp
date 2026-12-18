import { describe, expect, it } from "vitest";
import { projectSlugSchema, testIdSchema } from "./inputs.js";

describe("tool input schemas", () => {
  it("REQ-TOOL-008: accepts radar project slugs", () => {
    expect(projectSlugSchema.safeParse("demo-shop").success).toBe(true);
  });

  it("REQ-TOOL-008: rejects slugs with other characters", () => {
    for (const bad of ["Demo", "demo/../x", "demo shop", "", "demo?x=1"]) {
      expect(projectSlugSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("REQ-TOOL-008: accepts radar test IDs", () => {
    expect(testIdSchema.safeParse("cmxsz1gnu0000y12vct1kpxxp").success).toBe(true);
  });

  it("REQ-TOOL-008: rejects test IDs with other characters or over 64 characters", () => {
    for (const bad of ["../projects", "a b", "", "x".repeat(65)]) {
      expect(testIdSchema.safeParse(bad).success).toBe(false);
    }
  });
});
