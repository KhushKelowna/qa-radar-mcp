import { describe, expect, it } from "vitest";
import { buildIndex, rankSimilar, stem, terms, verdictFor, words, type Bug } from "./similarity.js";

function bug(id: string, title: string, body: string | null = null, state: Bug["state"] = "open"): Bug {
  return { id, title, body, state, url: null, source: "test" };
}

describe("words", () => {
  it("REQ-DUP-002: lowercases, splits on punctuation and drops common words", () => {
    expect(words("The Discount-Total is NOT shown!")).toEqual(["discount", "total", "shown"]);
  });

  it("REQ-DUP-002: replaces digits with 0 so timings and ids match", () => {
    expect(words("Timeout 5000ms on run 1108")).toEqual(["timeout", "0ms", "run", "0"]);
  });

  it("REQ-DUP-002: drops single letters", () => {
    expect(words("a b c checkout")).toEqual(["checkout"]);
  });
});

describe("terms", () => {
  it("REQ-DUP-002: adds pairs of adjacent words", () => {
    expect(terms("discount total shown")).toEqual(["discount", "total", "shown", "discount total", "total shown"]);
  });
});

describe("stem", () => {
  it("REQ-DUP-002: strips common suffixes so word forms match", () => {
    expect(["codes", "uploading", "loaded", "results"].map(stem)).toEqual(["code", "upload", "load", "result"]);
  });

  it("REQ-DUP-002: leaves short words and double s alone", () => {
    expect(["uses", "class", "red", "previous", "status", "analysis"].map(stem)).toEqual([
      "uses",
      "class",
      "red",
      "previous",
      "status",
      "analysis",
    ]);
  });
});

describe("verdictFor", () => {
  it("REQ-DUP-003: 0.3 and above is a likely duplicate, 0.15 to 0.3 is related", () => {
    expect(verdictFor(0.3)).toBe("likely duplicate");
    expect(verdictFor(0.29)).toBe("related");
    expect(verdictFor(0.15)).toBe("related");
    expect(verdictFor(0.14)).toBeNull();
  });
});

describe("rankSimilar", () => {
  const bugs = [
    bug("1", "Checkout discount total never appears", "Timeout waiting for discount-total after applying a code."),
    bug("2", "Avatar keeps loading after saving profile", "Spinner on avatar image for 10 seconds."),
    bug("3", "Cart badge count wrong", "Badge shows stale count."),
    bug("4", "Checkout payment iframe slow", "Timeout waiting for payment iframe."),
  ];
  const index = buildIndex(bugs);

  it("REQ-DUP-002: ranks the bug that shares the most specific terms first", () => {
    const matches = rankSimilar(index, "Discount total does not appear at checkout: timeout waiting for discount-total", 5);
    expect(matches[0]?.bug.id).toBe("1");
    expect(matches[0]?.verdict).toBe("likely duplicate");
  });

  it("REQ-DUP-003: leaves out bugs below 0.15", () => {
    const matches = rankSimilar(index, "Discount total does not appear at checkout", 5);
    expect(matches.map((m) => m.bug.id)).not.toContain("3");
    for (const match of matches) expect(match.score).toBeGreaterThanOrEqual(0.15);
  });

  it("REQ-DUP-003: returns nothing for unrelated text", () => {
    expect(rankSimilar(index, "Dark mode colours on the settings page", 5)).toEqual([]);
  });

  it("REQ-DUP-004: names the shared terms that contributed most, at most 5", () => {
    const [match] = rankSimilar(index, "Discount total does not appear at checkout: timeout waiting for discount-total", 5);
    expect(match?.sharedTerms.length).toBeLessThanOrEqual(5);
    expect(match?.sharedTerms).toContain("discount total");
  });

  it("REQ-DUP-004: shows shared terms as written in the new bug, not stemmed", () => {
    const renamed = buildIndex([bug("r", "Button renamed in app", "The data-testid was renamed.")]);
    const [match] = rankSimilar(renamed, "data-testid renamed", 5);
    expect(match?.sharedTerms).toContain("renamed");
    expect(match?.sharedTerms).not.toContain("renam");
  });

  it("REQ-DUP-002: counts title terms twice", () => {
    const titleVsBody = buildIndex([
      bug("title", "login redirect loop", "Other words here."),
      bug("body", "Other words here", "login redirect loop."),
    ]);
    const [first] = rankSimilar(titleVsBody, "login redirect loop", 5);
    expect(first?.bug.id).toBe("title");
  });

  it("REQ-DUP-001: applies the limit", () => {
    const many = buildIndex([bug("a", "checkout timeout"), bug("b", "checkout timeout again"), bug("c", "checkout timeout once more")]);
    expect(rankSimilar(many, "checkout timeout", 2)).toHaveLength(2);
  });

  it("REQ-DUP-003: an empty index or query finds nothing", () => {
    expect(rankSimilar(buildIndex([]), "checkout timeout", 5)).toEqual([]);
    expect(rankSimilar(index, "the and of", 5)).toEqual([]);
  });

  it("REQ-DUP-002: scores between 0 and 1, with identical text near 1", () => {
    const [match] = rankSimilar(index, "Cart badge count wrong. Badge shows stale count.", 5);
    expect(match?.bug.id).toBe("3");
    expect(match?.score).toBeGreaterThan(0.9);
    expect(match?.score).toBeLessThanOrEqual(1);
  });
});
