import { describe, expect, it } from "vitest";
import { containsPhrase, prefilter, type PrefilterKeyword } from "@/lib/discovery/prefilter";

const kw = (phrase: string, kind: "match_phrase" | "negative" = "match_phrase", weight = 1): PrefilterKeyword => ({
  phrase,
  kind,
  weight,
});

describe("containsPhrase", () => {
  it("matches with word boundaries", () => {
    expect(containsPhrase("i need a crm tool", "crm")).toBe(true);
    expect(containsPhrase("macro-crm-ish", "crm")).toBe(true); // non-word chars count as boundaries
    expect(containsPhrase("microcrmatic", "crm")).toBe(false); // embedded in a word
  });
  it("is case-insensitive", () => {
    expect(containsPhrase("Looking For A Tool", "looking for a tool")).toBe(true);
  });
  it("handles regex metacharacters safely", () => {
    expect(containsPhrase("cost is $50 (roughly)", "$50 (roughly)")).toBe(true);
  });
});

describe("prefilter", () => {
  const keywords = [
    kw("time tracking"),
    kw("track my hours"),
    kw("hiring", "negative"),
    kw("for hire", "negative"),
  ];

  it("passes posts matching positive keywords with question intent", () => {
    const r = prefilter(
      {
        title: "Any recommendations for time tracking?",
        body: "I run a small agency and need to track billable hours across clients. Looking for a tool that integrates with invoicing.",
      },
      keywords,
    );
    expect(r.passed).toBe(true);
    expect(r.matched).toContain("time tracking");
    expect(r.score).toBeGreaterThan(1);
  });

  it("fails posts with no positive match even with question words", () => {
    const r = prefilter(
      { title: "Any recommendations for a good laptop?", body: "Budget is $1000, mostly for gaming and browsing." },
      keywords,
    );
    expect(r.passed).toBe(false);
    expect(r.score).toBe(0);
  });

  it("disqualifies on negative keywords", () => {
    const r = prefilter(
      {
        title: "Hiring: need someone to build time tracking software",
        body: "We are hiring a developer to build internal time tracking.",
      },
      keywords,
    );
    expect(r.passed).toBe(false);
    expect(r.matched).toContain("-hiring");
  });

  it("penalizes very short bodies without a question", () => {
    const short = prefilter({ title: "time tracking", body: "yes" }, keywords);
    const question = prefilter({ title: "time tracking?", body: "yes" }, keywords);
    expect(short.score).toBeLessThan(question.score);
  });

  it("respects custom thresholds", () => {
    const r = prefilter(
      { title: "time tracking thoughts", body: "just musing about how time tracking works at big companies and why it exists" },
      keywords,
      5,
    );
    expect(r.passed).toBe(false);
  });

  it("weights keywords", () => {
    const weighted = prefilter(
      { title: "track my hours", body: "long enough body text to avoid the short-post penalty entirely, honest." },
      [kw("track my hours", "match_phrase", 2.5)],
    );
    expect(weighted.score).toBeGreaterThanOrEqual(2.5);
  });
});
