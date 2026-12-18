import { describe, expect, it } from "vitest";
import { DEFAULT_RADAR_URL, parseConfig } from "./config.js";

describe("parseConfig", () => {
  it("REQ-API-001: defaults to the live radar and a 10 second timeout", () => {
    expect(parseConfig({})).toMatchObject({ radarUrl: DEFAULT_RADAR_URL, timeoutMs: 10_000 });
    expect(DEFAULT_RADAR_URL).toBe("https://flaky-test-radar.vercel.app");
  });

  it("REQ-API-001: accepts an http URL and drops a trailing slash", () => {
    expect(parseConfig({ RADAR_URL: "http://localhost:3000/" }).radarUrl).toBe("http://localhost:3000");
  });

  it("REQ-API-001: rejects a URL that is not http or https", () => {
    expect(() => parseConfig({ RADAR_URL: "file:///etc/passwd" })).toThrow(/RADAR_URL must be an http or https URL/);
    expect(() => parseConfig({ RADAR_URL: "not a url" })).toThrow(/RADAR_URL must be an http or https URL/);
  });

  it("REQ-API-004: reads the timeout from RADAR_TIMEOUT_MS", () => {
    expect(parseConfig({ RADAR_TIMEOUT_MS: "2500" }).timeoutMs).toBe(2500);
  });

  it("REQ-API-004: rejects a timeout that is not a positive whole number", () => {
    expect(() => parseConfig({ RADAR_TIMEOUT_MS: "0" })).toThrow(/RADAR_TIMEOUT_MS/);
    expect(() => parseConfig({ RADAR_TIMEOUT_MS: "soon" })).toThrow(/RADAR_TIMEOUT_MS/);
  });

  it("REQ-API-001: treats an empty RADAR_URL as unset", () => {
    expect(parseConfig({ RADAR_URL: "" }).radarUrl).toBe(DEFAULT_RADAR_URL);
  });

  it("REQ-DUP-005: uses the demo bugs when neither BUG_REPOS nor BUG_FILE is set", () => {
    expect(parseConfig({})).toMatchObject({ bugRepos: [], bugFile: undefined, useDemoBugs: true, githubToken: undefined });
  });

  it("REQ-DUP-005: reads BUG_REPOS, BUG_FILE and GITHUB_TOKEN", () => {
    expect(parseConfig({ BUG_REPOS: "o/a, o/b", BUG_FILE: "bugs.json", GITHUB_TOKEN: "t" })).toMatchObject({
      bugRepos: ["o/a", "o/b"],
      bugFile: "bugs.json",
      useDemoBugs: false,
      githubToken: "t",
    });
    expect(parseConfig({ BUG_REPOS: "o/a" }).useDemoBugs).toBe(false);
  });

  it("REQ-DUP-005: rejects a bad BUG_REPOS entry", () => {
    expect(() => parseConfig({ BUG_REPOS: "nope" })).toThrow(/BUG_REPOS entries must be owner\/name/);
  });
});
