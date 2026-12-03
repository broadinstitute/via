import { describe, expect, it } from "vitest";
import { maskSmallCounts } from "./smallCounts";

const HEADER = [
  "variant",
  "aou_max_subpop_af",
  "aou_max_subpop_ac",
  "aou_max_subpop_an",
  "gnomad_max_subpop_ac",
  "gnomad_max_subpop_an",
  "filtered_ac",
  "filtered_an",
  "filtered_af",
  "n_homalt",
  "n_het",
  "clinvar_plp_in_trans",
  "odds_ratio",
  "odds_ratio_ci_low",
  "odds_ratio_ci_high",
  "clinvar_stars",
];

/** A row with every figure large enough to show, overridden by `cells`. */
function row(cells: Record<string, string> = {}): string[] {
  const base: Record<string, string> = {
    variant: "1-1-A-G",
    aou_max_subpop_af: "0.012000",
    aou_max_subpop_ac: "24",
    aou_max_subpop_an: "2000",
    gnomad_max_subpop_ac: "5",
    gnomad_max_subpop_an: "30",
    filtered_ac: "102", // 2 × 21 homozygotes + 60 heterozygotes
    filtered_an: "1000",
    filtered_af: "0.0720",
    n_homalt: "21",
    n_het: "60", // 35 of them without a P/LP variant in trans
    clinvar_plp_in_trans: "25",
    odds_ratio: "4.381",
    odds_ratio_ci_low: "2.718",
    odds_ratio_ci_high: "7.007",
    clinvar_stars: "1",
  };
  return HEADER.map((column) => cells[column] ?? base[column]);
}

/** The masked row as a column → cell map, for readable assertions. */
function masked(cells: Record<string, string> = {}): Record<string, string> {
  const values = maskSmallCounts(HEADER, row(cells));
  return Object.fromEntries(HEADER.map((column, index) => [column, values[index]]));
}

describe("maskSmallCounts", () => {
  it("leaves a row with no small counts unchanged", () => {
    expect(maskSmallCounts(HEADER, row())).toEqual(row());
  });

  it("hides participant counts of 1 to 19 as <20, and shows 20, which is allowed", () => {
    expect(masked({ clinvar_plp_in_trans: "1" }).clinvar_plp_in_trans).toBe("<20");
    expect(masked({ clinvar_plp_in_trans: "19" }).clinvar_plp_in_trans).toBe("<20");
    expect(masked({ clinvar_plp_in_trans: "20" }).clinvar_plp_in_trans).toBe("20");
  });

  it("shows zero, which the policy allows", () => {
    expect(masked({ clinvar_plp_in_trans: "0" }).clinvar_plp_in_trans).toBe("0");
    expect(masked({ aou_max_subpop_ac: "0", aou_max_subpop_af: "0.000000" })).toMatchObject({
      aou_max_subpop_ac: "0",
      aou_max_subpop_af: "0.000000",
    });
  });

  it("hides allele numbers under 40, since that's 19 or fewer people", () => {
    expect(masked({ aou_max_subpop_an: "39" }).aou_max_subpop_an).toBe("<40");
    expect(masked({ aou_max_subpop_an: "40" }).aou_max_subpop_an).toBe("40");
  });

  it("hides an AF computed from a hidden AC or AN, but not one from public gnomAD figures", () => {
    expect(masked({ aou_max_subpop_ac: "3" })).toMatchObject({ aou_max_subpop_ac: "<20", aou_max_subpop_af: "suppressed" });
    expect(masked({ aou_max_subpop_an: "30" })).toMatchObject({ aou_max_subpop_an: "<40", aou_max_subpop_af: "suppressed" });
    expect(masked()).toMatchObject({ gnomad_max_subpop_ac: "5", gnomad_max_subpop_an: "30" });
  });

  it("hides the matched AF and the odds ratio when the matched AC or AN is hidden, in any form", () => {
    expect(masked({ filtered_an: "36" })).toMatchObject({
      filtered_an: "<40",
      filtered_af: "suppressed",
      odds_ratio: "suppressed",
    });
    expect(masked({ filtered_ac: "3", odds_ratio_ci_high: "Inf" })).toMatchObject({
      odds_ratio: "suppressed",
      odds_ratio_ci_low: "suppressed",
      odds_ratio_ci_high: "suppressed",
    });
    expect(masked({ filtered_ac: "3", odds_ratio: "1.2e-7" }).odds_ratio).toBe("suppressed");
  });

  it("hides AC, het and hom together when any one is small, so none can be worked out", () => {
    // 2 × 3 + 30 = 36: the small hom count would follow from AC and het.
    expect(masked({ n_homalt: "3", n_het: "30", filtered_ac: "36" })).toMatchObject({
      n_homalt: "<20",
      n_het: "suppressed",
      filtered_ac: "suppressed",
      filtered_af: "suppressed",
      odds_ratio: "suppressed",
    });
  });

  it("hides AN and the genotype counts when they'd give away 1 to 19 homozygous-reference participants", () => {
    // 100 / 2 − 21 − 25 = 4 called participants without the variant, though every figure is over 20.
    expect(masked({ filtered_an: "100", n_homalt: "21", n_het: "25", filtered_ac: "67" })).toMatchObject({
      filtered_an: "suppressed",
      n_homalt: "suppressed",
      n_het: "suppressed",
      filtered_ac: "suppressed",
      filtered_af: "suppressed",
      odds_ratio: "suppressed",
    });
    // 19 is still hidden; 20, or 0 (every called participant a carrier), is allowed.
    expect(masked({ filtered_an: "140", n_homalt: "21", n_het: "30" }).filtered_an).toBe("suppressed");
    expect(masked({ filtered_an: "142", n_homalt: "21", n_het: "30" }).filtered_an).toBe("142");
    expect(masked({ filtered_an: "102", n_homalt: "21", n_het: "30" }).filtered_an).toBe("102");
  });

  it("keeps a zero showing when hiding counts for a small homozygous-reference count", () => {
    // 60 / 2 − 0 − 25 = 5.
    expect(masked({ filtered_an: "60", n_homalt: "0", n_het: "25", filtered_ac: "25" })).toMatchObject({
      filtered_an: "suppressed",
      n_homalt: "0",
      n_het: "suppressed",
      filtered_ac: "suppressed",
    });
  });

  it("hides the in-trans count when it would give away 1 to 19 heterozygotes without one", () => {
    // 30 − 25 = 5 heterozygotes without a P/LP variant in trans, though both counts are over 20.
    expect(
      masked({ filtered_an: "1000", filtered_ac: "30", n_homalt: "0", n_het: "30", clinvar_plp_in_trans: "25" }),
    ).toMatchObject({
      clinvar_plp_in_trans: "suppressed",
      // Hiding the in-trans count is enough: the genotype counts and what's computed from them stay.
      n_het: "30",
      filtered_ac: "30",
      filtered_af: "0.0720",
      odds_ratio: "4.381",
    });
    // 19 is still hidden; 20, or 0 (every heterozygote has one), is allowed.
    expect(masked({ n_het: "44", clinvar_plp_in_trans: "25" }).clinvar_plp_in_trans).toBe("suppressed");
    expect(masked({ n_het: "45", clinvar_plp_in_trans: "25" }).clinvar_plp_in_trans).toBe("25");
    expect(masked({ n_het: "60", clinvar_plp_in_trans: "60" }).clinvar_plp_in_trans).toBe("60");
  });

  it("hides the max-subpopulation AC and AF when AN − AC gives away 1 to 19 reference-allele carriers", () => {
    // 100 − 99 = 1 reference allele: exactly one heterozygote, though both counts are over 20.
    expect(masked({ aou_max_subpop_ac: "99", aou_max_subpop_an: "100", aou_max_subpop_af: "0.990000" })).toMatchObject({
      aou_max_subpop_ac: "suppressed",
      aou_max_subpop_af: "suppressed",
      aou_max_subpop_an: "100",
    });
    // 19 is still hidden; 20, or 0 (the variant fixed in the subpopulation), is allowed.
    expect(masked({ aou_max_subpop_ac: "81", aou_max_subpop_an: "100" }).aou_max_subpop_ac).toBe("suppressed");
    expect(masked({ aou_max_subpop_ac: "80", aou_max_subpop_an: "100" }).aou_max_subpop_ac).toBe("80");
    expect(masked({ aou_max_subpop_ac: "100", aou_max_subpop_an: "100" }).aou_max_subpop_ac).toBe("100");
  });

  it("checks the max-subpopulation pair in an export without a phenotype filter", () => {
    const matchedNa = { filtered_ac: "n/a", filtered_an: "n/a", filtered_af: "n/a", n_homalt: "n/a", n_het: "n/a" };
    expect(
      masked({ ...matchedNa, clinvar_plp_in_trans: "n/a", odds_ratio: "n/a", odds_ratio_ci_low: "n/a", odds_ratio_ci_high: "n/a", aou_max_subpop_ac: "99", aou_max_subpop_an: "100" }),
    ).toMatchObject({ aou_max_subpop_ac: "suppressed", aou_max_subpop_af: "suppressed", filtered_ac: "n/a", odds_ratio: "n/a" });
  });

  it("keeps a zero in a linked group showing", () => {
    expect(masked({ n_homalt: "0", n_het: "7", filtered_ac: "7" })).toMatchObject({
      n_homalt: "0",
      n_het: "<20",
      filtered_ac: "<20",
    });
  });

  it("leaves n/a and non-count columns alone", () => {
    expect(masked({ filtered_ac: "n/a", filtered_an: "n/a", filtered_af: "n/a", n_homalt: "n/a", n_het: "n/a", odds_ratio: "n/a" }))
      .toMatchObject({ filtered_ac: "n/a", filtered_af: "n/a", odds_ratio: "n/a", clinvar_stars: "1" });
  });

  it("refuses a row that doesn't match the header", () => {
    expect(() => maskSmallCounts(HEADER, ["1-1-A-G"])).toThrow(`1 cells for ${HEADER.length} columns`);
  });
});
