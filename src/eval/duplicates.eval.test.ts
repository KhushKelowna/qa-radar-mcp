/**
 * REQ-DUP-010: duplicate search must keep finding the labelled duplicates in the demo bugs.
 * Changing the ranking or the thresholds must keep this green.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { bugFileSchema, bugsFromFile } from "../lib/bug-schemas.js";
import { buildIndex, rankSimilar, verdictFor } from "../lib/similarity.js";

const bugs = bugsFromFile(bugFileSchema.parse(JSON.parse(readFileSync("data/demo-bugs.json", "utf8"))));
const evalSet = z
  .object({ cases: z.array(z.object({ text: z.string(), duplicateOf: z.string().nullable() })) })
  .parse(JSON.parse(readFileSync("data/demo-eval.json", "utf8")));
const index = buildIndex(bugs);
const withDuplicate = evalSet.cases.filter((c) => c.duplicateOf !== null);
const withoutDuplicate = evalSet.cases.filter((c) => c.duplicateOf === null);

describe("duplicate search evaluation", () => {
  it("REQ-DUP-010: the evaluation set covers both kinds of case and only known bugs", () => {
    expect(withDuplicate.length).toBeGreaterThanOrEqual(5);
    expect(withoutDuplicate.length).toBeGreaterThanOrEqual(3);
    const ids = new Set(bugs.map((bug) => bug.id));
    for (const c of withDuplicate) expect(ids).toContain(c.duplicateOf);
  });

  it.each(withDuplicate)("REQ-DUP-010: ranks $duplicateOf first for: $text", ({ text, duplicateOf }) => {
    const [first] = rankSimilar(index, text, 5);
    expect(first?.bug.id).toBe(duplicateOf);
  });

  it("REQ-DUP-010: calls at least 80% of real duplicates a likely duplicate", () => {
    const likely = withDuplicate.filter(({ text }) => rankSimilar(index, text, 1)[0]?.verdict === "likely duplicate");
    expect(likely.length / withDuplicate.length).toBeGreaterThanOrEqual(0.8);
  });

  it.each(withoutDuplicate)("REQ-DUP-010: finds no likely duplicate for: $text", ({ text }) => {
    const [first] = rankSimilar(index, text, 1);
    expect(first === undefined || verdictFor(first.score) !== "likely duplicate").toBe(true);
  });
});
