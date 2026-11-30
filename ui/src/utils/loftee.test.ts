import { describe, expect, it } from "vitest";
import { plofTooltip } from "./loftee";

describe("plofTooltip", () => {
  it("names a clean high-confidence call and says nothing was flagged", () => {
    expect(plofTooltip("HC", [], [])).toBe("High-confidence loss of function (LOFTEE)\n\nNo caveats flagged.");
  });

  it("explains each filter on a low-confidence call", () => {
    expect(plofTooltip("LC", ["END_TRUNC", "INCOMPLETE_CDS"], [])).toBe(
      [
        "Low-confidence loss of function (LOFTEE)",
        "",
        "Why low confidence:",
        "• Near the end of the coding sequence, so the shortened protein may keep its function.",
        "• The transcript's coding sequence has an undefined start or end.",
      ].join("\n"),
    );
  });

  it("lists flags as caveats, singular for one", () => {
    expect(plofTooltip("HC", [], ["SINGLE_EXON"])).toBe(
      "High-confidence loss of function (LOFTEE)\n\nCaveat:\n• Single-exon transcript, so nonsense-mediated decay doesn't apply.",
    );
    expect(plofTooltip("HC", [], ["PHYLOCSF_WEAK", "NAGNAG_SITE"])).toContain("Caveats:\n• The exon is weakly conserved");
  });

  it("shows a code it has no reading for as the code itself", () => {
    expect(plofTooltip("LC", ["SOME_NEW_FILTER"], [])).toContain("• SOME_NEW_FILTER");
  });
});
