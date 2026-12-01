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
        "• The LoF variant falls in the last filter_position of the transcript (default = 0.05).",
        "• The LoF falls in a transcript whose start or stop codons are not known.",
      ].join("\n"),
    );
  });

  it("lists flags as caveats, singular for one", () => {
    expect(plofTooltip("HC", [], ["SINGLE_EXON"])).toBe(
      "High-confidence loss of function (LOFTEE)\n\nCaveat:\n• The LoF falls in a single exon transcript.",
    );
    expect(plofTooltip("HC", [], ["PHYLOCSF_WEAK", "NAGNAG_SITE"])).toContain(
      "Caveats:\n• The LoF falls in an exon that does not exhibit",
    );
  });

  it("reads NON_CAN_SPLICE as the flag LOFTEE emits it as", () => {
    expect(plofTooltip("HC", [], ["NON_CAN_SPLICE"])).toContain("• The LoF is a splice variant that falls in a non-canonical");
  });

  it("shows a code it has no reading for as the code itself", () => {
    expect(plofTooltip("LC", ["SOME_NEW_FILTER"], [])).toContain("• SOME_NEW_FILTER");
  });
});
