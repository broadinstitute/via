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
        "• The variant is near the end of the coding sequence, so the shortened protein may keep its function.",
        "• The transcript's coding sequence has an undefined start or end.",
      ].join("\n"),
    );
  });

  it("lists flags as caveats, singular for one", () => {
    expect(plofTooltip("HC", [], ["SINGLE_EXON"])).toBe(
      "High-confidence loss of function (LOFTEE)\n\nCaveat:\n• The variant is in a single-exon transcript.",
    );
    expect(plofTooltip("HC", [], ["PHYLOCSF_WEAK", "NAGNAG_SITE"])).toContain(
      "Caveats:\n• The exon is weakly conserved across species.",
    );
  });

  it("reads NON_CAN_SPLICE as either a filter (LOFTEE before late 2018) or a flag (since)", () => {
    const reading = "• The variant is at a non-canonical splice site (not GT..AG).";
    expect(plofTooltip("LC", ["NON_CAN_SPLICE"], [])).toContain(`Why low confidence:\n${reading}`);
    expect(plofTooltip("HC", [], ["NON_CAN_SPLICE"])).toContain(`Caveat:\n${reading}`);
  });

  it("shows a code it has no reading for as the code itself", () => {
    expect(plofTooltip("LC", ["SOME_NEW_FILTER"], [])).toContain("• SOME_NEW_FILTER");
  });
});
