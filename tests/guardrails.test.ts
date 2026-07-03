import { describe, expect, it } from "vitest";
import { applyGuardrails } from "@/lib/ai/draft";
import type { RuleSummary } from "@/lib/ai/rules-summary";

const baseDraft = {
  should_skip: false,
  skip_reason: undefined as string | undefined,
  content:
    "For agency work I'd track per-client from day one — retrofitting is painful. I built TrackThing for exactly this (disclosure: my product), free tier covers 3 clients: https://trackthing.dev",
  includes_link: true,
  discloses_affiliation: true,
  confidence: 0.85,
};

const restrictedRules: RuleSummary = {
  selfPromoPolicy: "restricted",
  disclosureRequired: true,
  linkPolicy: "links allowed in comments",
  toneNotes: "practical",
  redFlags: [],
};

describe("applyGuardrails", () => {
  it("passes a good draft", () => {
    const r = applyGuardrails(baseDraft, restrictedRules);
    expect(r.ok).toBe(true);
    expect(r.content).toContain("TrackThing");
  });

  it("rejects when the model wants to skip", () => {
    const r = applyGuardrails({ ...baseDraft, should_skip: true, skip_reason: "bad fit" }, restrictedRules);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("bad fit");
  });

  it("rejects low confidence", () => {
    expect(applyGuardrails({ ...baseDraft, confidence: 0.4 }, restrictedRules).ok).toBe(false);
  });

  it("rejects too-short drafts", () => {
    expect(applyGuardrails({ ...baseDraft, content: "nice!" }, restrictedRules).ok).toBe(false);
  });

  it("rejects when link self-report contradicts content", () => {
    const r = applyGuardrails({ ...baseDraft, includes_link: false }, restrictedRules);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/link/);
  });

  it("strips links in promo-banned subs instead of posting them", () => {
    const banned: RuleSummary = { ...restrictedRules, selfPromoPolicy: "banned" };
    const r = applyGuardrails(baseDraft, banned);
    expect(r.ok).toBe(true);
    expect(r.content).not.toContain("http");
  });

  it("rejects claimed-but-missing disclosure in restricted subs", () => {
    const r = applyGuardrails(
      {
        ...baseDraft,
        content:
          "You should try TrackThing for this use case, it handles per-client hour tracking really well and has a free tier.",
        includes_link: false,
      },
      restrictedRules,
    );
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/disclosure/);
  });

  it("treats missing rule summaries as unknown (conservative)", () => {
    const noDisclosure = {
      ...baseDraft,
      content: "Plain helpful advice about spreadsheets that is long enough to pass the length check easily.",
      includes_link: false,
      discloses_affiliation: false,
    };
    // No disclosure claimed → nothing to verify; passes on content quality alone.
    expect(applyGuardrails(noDisclosure, null).ok).toBe(true);
  });
});
