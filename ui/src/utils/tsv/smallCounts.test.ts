import { describe, expect, it } from "vitest";
import { COHORT_WIDE, MASKED_COLUMNS, maskSmallCounts } from "./smallCounts";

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
function masked(cells: Record<string, string> = {}, known: Record<string, string> = {}): Record<string, string> {
  const values = maskSmallCounts(HEADER, row(cells), known);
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

  it("bounds an AF computed from a small AC, hides one computed from a hidden AN, and leaves public gnomAD figures", () => {
    // AC of 1 to 19 out of 2000 alleles: the AF is under 20 / 2000, which says no more than "<20".
    expect(masked({ aou_max_subpop_ac: "3" })).toMatchObject({ aou_max_subpop_ac: "<20", aou_max_subpop_af: "<0.010000" });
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

  describe("ranges in place of suppressed figures", () => {
    // Three heterozygotes and no homozygotes: AC 3 is "<20" and nothing else is hidden.
    const smallAc = { filtered_ac: "3", n_het: "3", n_homalt: "0", clinvar_plp_in_trans: "0" };
    const cohortWide = { [COHORT_WIDE.ac]: "100", [COHORT_WIDE.an]: "24000" };

    it("bounds the matched AF by 20 / AN, rounded up to the column's four decimals", () => {
      expect(masked(smallAc)).toMatchObject({ filtered_ac: "<20", filtered_an: "1000", filtered_af: "<0.0200" });
      // 20 / 98 = 0.20408…, rounded up, never to nearest, so the bound is never tighter than the counts.
      expect(masked({ ...smallAc, filtered_an: "98" }).filtered_af).toBe("<0.2041");
    });

    it("gives the odds ratio and its interval as the range they span over AC = 1 to 19", () => {
      const result = masked(smallAc, cohortWide);
      for (const column of ["odds_ratio", "odds_ratio_ci_low", "odds_ratio_ci_high"]) {
        expect(result[column]).toMatch(/^\[[\d.e+-]+, ([\d.e+-]+|Inf)\]$/);
      }
      // Every AC the label allows gives an odds ratio inside the printed range.
      const [low, high] = result.odds_ratio.slice(1, -1).split(", ").map(Number);
      expect(low).toBeLessThan(high);
      expect(low).toBeLessThanOrEqual(0.24); // AC = 1: 1/999 against 99/22901, about 0.23
      expect(high).toBeGreaterThanOrEqual(4.5); // AC = 19: about 4.5
    });

    it("keeps the odds ratio suppressed without the cohort-wide counts to compute the range from", () => {
      expect(masked(smallAc).odds_ratio).toBe("suppressed");
    });

    it("keeps figures suppressed when the AC is hidden for any reason but being small", () => {
      // Linked to a small homozygote count, AC reads "suppressed": a range would undo the linking.
      expect(masked({ n_homalt: "3", n_het: "30", filtered_ac: "36" }, cohortWide)).toMatchObject({
        filtered_ac: "suppressed",
        filtered_af: "suppressed",
        odds_ratio: "suppressed",
      });
      // A small AC linked to a "suppressed" one becomes "suppressed" too, and so does its AF.
      expect(masked({ filtered_ac: "3", n_het: "60", n_homalt: "21" })).toMatchObject({
        filtered_ac: "suppressed",
        filtered_af: "suppressed",
      });
      // Hidden by its AN, AC stays "suppressed" and the AF with it.
      expect(masked({ ...smallAc, filtered_an: "36" }, cohortWide)).toMatchObject({
        filtered_an: "<40",
        filtered_af: "suppressed",
        odds_ratio: "suppressed",
      });
      // The max subpopulation's AC hidden by a small number of reference alleles keeps its AF hidden.
      expect(masked({ aou_max_subpop_ac: "1990", aou_max_subpop_an: "2000" })).toMatchObject({
        aou_max_subpop_ac: "suppressed",
        aou_max_subpop_af: "suppressed",
      });
    });

    it("leaves n/a alone", () => {
      expect(masked({ ...smallAc, odds_ratio: "n/a", odds_ratio_ci_low: "n/a", odds_ratio_ci_high: "n/a" }, cohortWide)).toMatchObject({
        odds_ratio: "n/a",
        odds_ratio_ci_low: "n/a",
        odds_ratio_ci_high: "n/a",
      });
    });
  });

  it("hides AC, het and hom together when any one is small, so none can be worked out", () => {
    // 2 × 3 + 30 = 36: the small hom count would follow from AC and het.
    // The small one is labelled "suppressed" too, so the labels don't tell it apart from the rest.
    expect(masked({ n_homalt: "3", n_het: "30", filtered_ac: "36" })).toMatchObject({
      n_homalt: "suppressed",
      n_het: "suppressed",
      filtered_ac: "suppressed",
      filtered_af: "suppressed",
      odds_ratio: "suppressed",
    });
  });

  it("gives a linked group one label, so mixed labels can't pin a count with the participants called", () => {
    // 42 / 2 = 21 called. Labelled "suppressed" (≥ 20) and "<20" (1 to 19), homozygotes and
    // heterozygotes could only be 20 and 1. As one label, each says only "not zero".
    expect(
      masked({ filtered_an: "42", n_homalt: "20", n_het: "1", filtered_ac: "41", clinvar_plp_in_trans: "0" }),
    ).toMatchObject({
      filtered_an: "42",
      n_homalt: "suppressed",
      n_het: "suppressed",
      filtered_ac: "suppressed",
      filtered_af: "suppressed",
      odds_ratio: "suppressed",
      clinvar_plp_in_trans: "0",
    });
  });

  it("hides the in-trans count when the heterozygotes are hidden, since it's a floor on them", () => {
    // In trans = 20 would put heterozygotes at ≥ 20; with homozygotes ≥ 1 and 21 called, that's
    // exactly 20 heterozygotes and 1 homozygote.
    expect(
      masked({ filtered_an: "42", n_homalt: "1", n_het: "20", filtered_ac: "22", clinvar_plp_in_trans: "20" }),
    ).toMatchObject({
      n_homalt: "suppressed",
      n_het: "suppressed",
      filtered_ac: "suppressed",
      clinvar_plp_in_trans: "suppressed",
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

  it("gives the in-trans count one label under 21 heterozygotes, where \"suppressed\" could only mean 20", () => {
    const inTrans = (het: string, plp: string) =>
      masked({ filtered_ac: het, filtered_an: "1000", n_homalt: "0", n_het: het, clinvar_plp_in_trans: plp });
    // In trans 20 is hidden for leaving 1 heterozygote without; 1 to 19 read the same, so no value is pinned.
    for (const plp of ["1", "19", "20"]) expect(inTrans("21", plp).clinvar_plp_in_trans, plp).toBe("suppressed");
    expect(inTrans("21", "21").clinvar_plp_in_trans).toBe("21");
    expect(inTrans("21", "0").clinvar_plp_in_trans).toBe("0");
    // The heterozygotes and what follows from them stay.
    expect(inTrans("21", "20")).toMatchObject({ n_het: "21", filtered_ac: "21", filtered_af: "0.0720" });
    // Under 22, "suppressed" could be 20 or 21, so the labels stay apart.
    expect(inTrans("22", "1").clinvar_plp_in_trans).toBe("<20");
    expect(inTrans("22", "20").clinvar_plp_in_trans).toBe("suppressed");
  });

  it("gives the matched AC one label under a cohort-wide AC of 21, where \"suppressed\" could only mean 20", () => {
    const matched = (cohortAc: string, ac: string) =>
      masked(
        { filtered_ac: ac, filtered_an: "1000", n_homalt: "0", n_het: ac, clinvar_plp_in_trans: "0" },
        { [COHORT_WIDE.ac]: cohortAc, [COHORT_WIDE.an]: "24000" },
      );
    for (const ac of ["1", "19", "20"]) {
      // Linked counts follow, and the AF gets no bound: "<0.0200" would tell 1 to 19 from 20.
      expect(matched("21", ac), ac).toMatchObject({ filtered_ac: "suppressed", n_het: "suppressed", filtered_af: "suppressed" });
    }
    expect(matched("21", "21").filtered_ac).toBe("21");
    expect(matched("21", "0").filtered_ac).toBe("0");
    expect(matched("22", "1")).toMatchObject({ filtered_ac: "<20", filtered_af: "<0.0200" });
  });

  it("gives the matched AN one label under a cohort-wide AN of 41", () => {
    const an = (cohortAn: string, matchedAn: string) =>
      masked(
        { filtered_an: matchedAn, filtered_ac: "n/a", n_homalt: "n/a", n_het: "n/a", clinvar_plp_in_trans: "n/a" },
        { [COHORT_WIDE.an]: cohortAn },
      ).filtered_an;
    expect([an("41", "39"), an("41", "40"), an("41", "41")]).toEqual(["suppressed", "suppressed", "41"]);
    expect(an("42", "39")).toBe("<40");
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

  it("hides an AC whose AN is hidden, since it would pin the AN down", () => {
    // AN < 40 and AC = 38 leave only AN = 38 (an autosomal AN is even): exactly 19 participants.
    expect(masked({ aou_max_subpop_ac: "38", aou_max_subpop_an: "38", aou_max_subpop_af: "1.000000" })).toMatchObject({
      aou_max_subpop_ac: "suppressed",
      aou_max_subpop_an: "<40",
      aou_max_subpop_af: "suppressed",
    });
    // The matched pair too, even with no genotype counts to hide AC through.
    expect(
      masked({ filtered_ac: "38", filtered_an: "38", n_homalt: "n/a", n_het: "n/a", clinvar_plp_in_trans: "n/a" }),
    ).toMatchObject({ filtered_ac: "suppressed", filtered_an: "<40", filtered_af: "suppressed", odds_ratio: "suppressed" });
    // A zero AC bounds nothing, so it stays.
    expect(masked({ aou_max_subpop_ac: "0", aou_max_subpop_an: "30" }).aou_max_subpop_ac).toBe("0");
  });

  it("hides the matched AC when the cohort-wide AC leaves 1 to 19 alternate alleles outside the group", () => {
    // 100 − 95 = 5 unmatched alternate alleles, though every exported figure is over 20.
    const known = { [COHORT_WIDE.ac]: "100", [COHORT_WIDE.an]: "24000" };
    expect(
      masked({ filtered_ac: "95", filtered_an: "1000", n_homalt: "0", n_het: "95", clinvar_plp_in_trans: "0" }, known),
    ).toMatchObject({
      filtered_ac: "suppressed",
      n_het: "suppressed",
      n_homalt: "0",
      filtered_an: "1000",
      filtered_af: "suppressed",
      odds_ratio: "suppressed",
      odds_ratio_ci_low: "suppressed",
      odds_ratio_ci_high: "suppressed",
    });
    // 19 is still hidden; 20, or 0 (every carrier allele in the group), is allowed.
    const ac = (cohortAc: string) =>
      masked({ filtered_ac: "95", n_homalt: "0", n_het: "95" }, { [COHORT_WIDE.ac]: cohortAc }).filtered_ac;
    expect(ac("114")).toBe("suppressed");
    expect(ac("115")).toBe("95");
    expect(ac("95")).toBe("95");
  });

  it("hides the matched AC when the cohort-wide counts leave 1 to 19 reference alleles outside the group", () => {
    // 300 homozygotes and 201 heterozygotes: AC 801 of 1800. Outside, (2000 − 1800) − (1000 − 801)
    // = 1 reference allele: exactly one heterozygote, though every exported figure is over 20.
    const reviewerRow = { filtered_ac: "801", filtered_an: "1800", n_homalt: "300", n_het: "201", clinvar_plp_in_trans: "25" };
    expect(masked(reviewerRow, { [COHORT_WIDE.ac]: "1000", [COHORT_WIDE.an]: "2000" })).toMatchObject({
      filtered_ac: "suppressed",
      n_homalt: "suppressed",
      n_het: "suppressed",
      clinvar_plp_in_trans: "suppressed",
      filtered_af: "suppressed",
      odds_ratio: "suppressed",
      // The matched AN says nothing about it once the AC is gone.
      filtered_an: "1800",
    });
    // 19 is still hidden; 20, or 0 (everyone outside has two copies), is allowed.
    const outside = (cohortAc: string) => masked(reviewerRow, { [COHORT_WIDE.ac]: cohortAc, [COHORT_WIDE.an]: "2000" }).filtered_ac;
    expect(outside("982")).toBe("suppressed");
    expect(outside("981")).toBe("801");
    expect(outside("1001")).toBe("801");
  });

  it("hides the matched AN when the cohort-wide AN leaves 1 to 19 participants called outside the group", () => {
    const an = (cohortAn: string) => masked({}, { [COHORT_WIDE.an]: cohortAn });
    // (1036 − 1000) / 2 = 18 participants; the AF and odds ratio computed from AN go too.
    expect(an("1036")).toMatchObject({ filtered_an: "suppressed", filtered_af: "suppressed", odds_ratio: "suppressed" });
    // 1 allele (a man on chrX) counts as a person; 40 alleles is 20, which is allowed.
    expect(an("1001").filtered_an).toBe("suppressed");
    expect(an("1040").filtered_an).toBe("1000");
  });

  it("hides the odds ratio when the cohort-wide AC it's computed from is 1 to 19, which isn't public", () => {
    const cohortWide = (ac: string) => ({ [COHORT_WIDE.ac]: ac, [COHORT_WIDE.an]: "24000" });
    const oddsRatio = (result: Record<string, string>) => [result.odds_ratio, result.odds_ratio_ci_low, result.odds_ratio_ci_high];
    const noCarriers = { filtered_ac: "0", n_het: "0", n_homalt: "0", clinvar_plp_in_trans: "0", filtered_af: "0.0000" };
    const smallAc = { filtered_ac: "3", n_het: "3", n_homalt: "0", clinvar_plp_in_trans: "0" };

    // No matched carriers: the interval's upper end differs for every cohort-wide AC, so it would
    // give a hidden one back. The matched figures themselves say nothing about it, and stay.
    const none = masked(noCarriers, cohortWide("5"));
    expect(oddsRatio(none)).toEqual(["suppressed", "suppressed", "suppressed"]);
    expect(none).toMatchObject({ filtered_ac: "0", filtered_af: "0.0000" });
    // A small matched AC gets no range either, though its AF bound doesn't use the cohort-wide AC.
    const small = masked(smallAc, cohortWide("19"));
    expect(oddsRatio(small)).toEqual(["suppressed", "suppressed", "suppressed"]);
    expect(small.filtered_af).toBe("<0.0200");

    // 20 is public, and so is 0: the figures computed from them stay.
    expect(oddsRatio(masked(smallAc, cohortWide("20")))).toEqual([
      expect.stringMatching(/^\[/),
      expect.stringMatching(/^\[/),
      expect.stringMatching(/^\[/),
    ]);
    expect(oddsRatio(masked(noCarriers, cohortWide("0")))).toEqual(["4.381", "2.718", "7.007"]);
  });

  it("checks against cohort-wide counts without writing them out", () => {
    const values = maskSmallCounts(HEADER, row(), { [COHORT_WIDE.ac]: "5000", [COHORT_WIDE.an]: "24000" });
    expect(values).toEqual(row());
    expect(values).not.toContain("5000");
  });

  it("keeps a zero in a linked group showing", () => {
    expect(masked({ n_homalt: "0", n_het: "7", filtered_ac: "7" })).toMatchObject({
      n_homalt: "0",
      n_het: "<20",
      filtered_ac: "<20",
    });
  });

  it("hides a count it can't read as a whole number, rather than letting it through", () => {
    for (const malformed of ["3.0", " 3", "-3", "1,234", "", "null"]) {
      expect(masked({ n_het: malformed }), malformed).toMatchObject({
        n_het: "suppressed",
        // Hidden like any other count: the linked counts and the figures computed from them go too.
        filtered_ac: "suppressed",
        n_homalt: "suppressed",
        filtered_af: "suppressed",
      });
    }
    expect(masked({ aou_max_subpop_an: "2,000" })).toMatchObject({ aou_max_subpop_an: "suppressed", aou_max_subpop_af: "suppressed" });
  });

  it("leaves n/a and non-count columns alone", () => {
    expect(masked({ filtered_ac: "n/a", filtered_an: "n/a", filtered_af: "n/a", n_homalt: "n/a", n_het: "n/a", odds_ratio: "n/a" }))
      .toMatchObject({ filtered_ac: "n/a", filtered_af: "n/a", odds_ratio: "n/a", clinvar_stars: "1" });
  });

  it("lists every column its rules use, and none of the cohort-wide counts it never writes", () => {
    expect([...MASKED_COLUMNS].sort()).toEqual(
      [
        "aou_max_subpop_ac",
        "aou_max_subpop_af",
        "aou_max_subpop_an",
        "clinvar_plp_in_trans",
        "filtered_ac",
        "filtered_af",
        "filtered_an",
        "n_het",
        "n_homalt",
        "odds_ratio",
        "odds_ratio_ci_high",
        "odds_ratio_ci_low",
      ].sort(),
    );
  });

  it("refuses a row that doesn't match the header", () => {
    expect(() => maskSmallCounts(HEADER, ["1-1-A-G"])).toThrow(`1 cells for ${HEADER.length} columns`);
  });
});
