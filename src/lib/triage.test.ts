import { describe, expect, it } from "vitest";
import { TRIAGE_TOOLS, triagePrompt } from "./triage.js";

describe("triagePrompt", () => {
  it("REQ-CC-004: names the project and every triage tool in order", () => {
    const text = triagePrompt("demo-shop");
    expect(text).toContain("project demo-shop (all branches)");
    const positions = TRIAGE_TOOLS.map((tool) => text.indexOf(tool));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("REQ-CC-004: passes the branch on when given", () => {
    expect(triagePrompt("demo-shop", "main")).toContain('project demo-shop on branch main');
    expect(triagePrompt("demo-shop", "main")).toContain('branch "main"');
  });

  it("REQ-CC-003: says never to file a bug", () => {
    expect(triagePrompt("demo-shop")).toContain("Do not file anything");
  });
});
