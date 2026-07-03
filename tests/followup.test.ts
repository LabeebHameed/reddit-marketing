import { describe, expect, it } from "vitest";
import { followupHeuristic } from "@/lib/ai/followup";
import { parseCommentPermalink } from "@/worker/jobs/track-engagement";

describe("followupHeuristic", () => {
  it("ignores short gratitude replies", () => {
    for (const body of ["thanks!", "Thank you", "ty", "cool", "awesome", "+1", "this", "will check it out!"]) {
      expect(followupHeuristic(body)).toBe("ignore");
    }
  });

  it("evaluates anything with a question mark", () => {
    expect(followupHeuristic("does it support CSV export?")).toBe("evaluate");
    expect(followupHeuristic("?")).toBe("evaluate");
  });

  it("evaluates replies addressing us without a question mark", () => {
    expect(followupHeuristic("your tool looks interesting but pricing seems steep")).toBe("evaluate");
  });

  it("evaluates long substantive replies", () => {
    expect(
      followupHeuristic(
        "I tried something similar last year and ran into issues with the api rate limits, curious how this handles that at scale.",
      ),
    ).toBe("evaluate");
  });

  it("ignores short non-addressed statements", () => {
    expect(followupHeuristic("neat idea")).toBe("ignore");
    expect(followupHeuristic("")).toBe("ignore");
  });
});

describe("parseCommentPermalink", () => {
  it("extracts article and comment ids", () => {
    expect(
      parseCommentPermalink("https://reddit.com/r/test/comments/1abc23/some_title_here/kxyz99/"),
    ).toEqual({ article: "1abc23", comment: "kxyz99" });
  });
  it("returns null for submission permalinks", () => {
    expect(parseCommentPermalink("https://reddit.com/r/test/comments/1abc23/")).toBeNull();
  });
});
