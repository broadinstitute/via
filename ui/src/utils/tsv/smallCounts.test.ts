import { describe, expect, it } from "vitest";
import { computeEnrichment } from "../statistics";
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
    filtered_af: "0.1020",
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

/**
 * Public cohort-wide counts with room for every figure in the base row. AF 0.0104: below the max
 * subpopulation's 0.012, as it must be.
 */
const COHORT = { [COHORT_WIDE.ac]: "500", [COHORT_WIDE.an]: "48000" };
/** Cohort-wide counts low enough in AF for a max subpopulation with a small AC. */
const RARE = { [COHORT_WIDE.ac]: "30", [COHORT_WIDE.an]: "48000" };
const cohort = (ac: string, an: string) => ({ [COHORT_WIDE.ac]: ac, [COHORT_WIDE.an]: an });

/** The masked row as a column → cell map, for readable assertions. */
function masked(cells: Record<string, string> = {}, known: Record<string, string> = COHORT): Record<string, string> {
  const values = maskSmallCounts(HEADER, row(cells), known);
  return Object.fromEntries(HEADER.map((column, index) => [column, values[index]]));
}

const MATCHED_COLUMNS = ["filtered_ac", "filtered_an", "filtered_af", "n_homalt", "n_het", "clinvar_plp_in_trans", "odds_ratio", "odds_ratio_ci_low", "odds_ratio_ci_high"];
const SUBPOP_COLUMNS = ["aou_max_subpop_ac", "aou_max_subpop_an", "aou_max_subpop_af"];
const pick = (result: Record<string, string>, columns: string[]) => columns.map((column) => result[column]);

describe("maskSmallCounts", () => {
  it("leaves a row with no small counts unchanged", () => {
    expect(maskSmallCounts(HEADER, row(), COHORT)).toEqual(row());
  });

  it("shows zero, and 20, which the policy allows", () => {
    expect(masked({ clinvar_plp_in_trans: "0" }).clinvar_plp_in_trans).toBe("0");
    expect(masked({ clinvar_plp_in_trans: "20" }).clinvar_plp_in_trans).toBe("20");
    expect(pick(masked({ aou_max_subpop_ac: "0", aou_max_subpop_af: "0.000000" }), SUBPOP_COLUMNS)).toEqual(["0", "2000", "0.000000"]);
  });

  describe("a small AC", () => {
    // Three heterozygotes and no homozygotes: AC 3, and nothing else small.
    const smallAc = { filtered_ac: "3", n_het: "3", n_homalt: "0", clinvar_plp_in_trans: "0", filtered_af: "0.0030" };

    it("reads <20 with the genotype counts behind it, keeps the AN, and bounds the AF by 20 / AN", () => {
      expect(masked(smallAc)).toMatchObject({
        filtered_ac: "<20",
        n_het: "<20",
        n_homalt: "0",
        clinvar_plp_in_trans: "0",
        filtered_an: "1000",
        filtered_af: "<0.0200",
      });
      // 20 / 98 = 0.20408…, rounded up, never to nearest, so the bound is never tighter than the counts.
      expect(masked({ ...smallAc, filtered_an: "98" }).filtered_af).toBe("<0.2041");
      // In trans, under a small number of heterozygotes, is small too.
      expect(masked({ ...smallAc, n_het: "5", filtered_ac: "5", clinvar_plp_in_trans: "2" }).clinvar_plp_in_trans).toBe("<20");
    });

    it("gives the odds ratio and its interval as ranges that hold the figures for every AC of 1 to 19", () => {
      const result = masked(smallAc, cohort("100", "24000"));
      const ranges = pick(result, ["odds_ratio", "odds_ratio_ci_low", "odds_ratio_ci_high"]).map((cell) => {
        const match = cell.match(/^\[(\S+), (\S+)\]$/);
        expect(match, cell).not.toBeNull();
        return match!.slice(1).map((end) => (end === "Inf" ? Infinity : Number(end)));
      });
      for (let ac = 1; ac < 20; ac++) {
        const { oddsRatio, ci } = computeEnrichment(ac, 1000, 100, 24000)!;
        [oddsRatio, ci![0], ci![1]].forEach((figure, column) => {
          expect(figure).toBeGreaterThanOrEqual(ranges[column][0]);
          expect(figure).toBeLessThanOrEqual(ranges[column][1]);
        });
      }
    });

    it("bounds the max subpopulation's AF the same way, to its six decimals", () => {
      expect(pick(masked({ aou_max_subpop_ac: "3" }, RARE), SUBPOP_COLUMNS)).toEqual(["<20", "2000", "<0.010000"]);
    });
  });

  describe("anchors: a block with any count of 1 to 19 a reader could work out is suppressed whole", () => {
    // Each anchor at 19, 20 and 0, as [cells, cohort-wide counts]. The block's AN is the tell: a
    // small-AC block keeps it, a suppressed one doesn't.
    const cases: { anchor: string; block: "matched" | "subpop"; at: Record<19 | 20 | 0, [Record<string, string>, Record<string, string>?]> }[] = [
      { anchor: "homozygotes", block: "matched", at: { 19: [{ n_homalt: "19", filtered_ac: "98" }], 20: [{ n_homalt: "20", filtered_ac: "100" }], 0: [{ n_homalt: "0", filtered_ac: "60" }] } },
      { anchor: "heterozygotes", block: "matched", at: { 19: [{ n_het: "19", filtered_ac: "61", clinvar_plp_in_trans: "0" }], 20: [{ n_het: "20", filtered_ac: "62", clinvar_plp_in_trans: "0" }], 0: [{ n_het: "0", filtered_ac: "42", clinvar_plp_in_trans: "0" }] } },
      { anchor: "in trans", block: "matched", at: { 19: [{ clinvar_plp_in_trans: "19" }], 20: [{ clinvar_plp_in_trans: "20" }], 0: [{ clinvar_plp_in_trans: "0" }] } },
      { anchor: "heterozygotes without one in trans", block: "matched", at: { 19: [{ clinvar_plp_in_trans: "41" }], 20: [{ clinvar_plp_in_trans: "40" }], 0: [{ clinvar_plp_in_trans: "60" }] } },
      // 21 + 60 carriers: AN / 2 − 81.
      { anchor: "called participants without the variant", block: "matched", at: { 19: [{ filtered_an: "200" }], 20: [{ filtered_an: "202" }], 0: [{ filtered_an: "162" }] } },
      { anchor: "matched allele number", block: "matched", at: { 19: [{ filtered_an: "39", filtered_ac: "0", n_homalt: "0", n_het: "0", clinvar_plp_in_trans: "0" }], 20: [{ filtered_an: "40", filtered_ac: "0", n_homalt: "0", n_het: "0", clinvar_plp_in_trans: "0" }], 0: [{ filtered_an: "0", filtered_ac: "0", n_homalt: "0", n_het: "0", clinvar_plp_in_trans: "0" }] } },
      { anchor: "alternate alleles outside the matched group", block: "matched", at: { 19: [{}, cohort("121", "48000")], 20: [{}, cohort("122", "48000")], 0: [{}, cohort("102", "48000")] } },
      // (cohort AN − 1000) − (cohort AC − 102), with cohort AC 47083.
      { anchor: "reference alleles outside the matched group", block: "matched", at: { 19: [{}, cohort("47083", "48000")], 20: [{}, cohort("47083", "48001")], 0: [{}, cohort("47083", "47981")] } },
      { anchor: "participants called outside the matched group", block: "matched", at: { 19: [{}, cohort("102", "1038")], 20: [{}, cohort("102", "1040")], 0: [{}, cohort("102", "1000")] } },
      { anchor: "subpopulation allele number", block: "subpop", at: { 19: [{ aou_max_subpop_an: "39", aou_max_subpop_ac: "0" }], 20: [{ aou_max_subpop_an: "40", aou_max_subpop_ac: "0" }], 0: [{ aou_max_subpop_an: "0", aou_max_subpop_ac: "0" }] } },
      { anchor: "subpopulation reference alleles", block: "subpop", at: { 19: [{ aou_max_subpop_an: "100", aou_max_subpop_ac: "81" }], 20: [{ aou_max_subpop_an: "100", aou_max_subpop_ac: "80" }], 0: [{ aou_max_subpop_an: "100", aou_max_subpop_ac: "100" }] } },
      { anchor: "alternate alleles outside the max subpopulation", block: "subpop", at: { 19: [{}, cohort("43", "48000")], 20: [{}, cohort("44", "48000")], 0: [{}, cohort("24", "48000")] } },
      // (cohort AN − 2000) − (cohort AC − 24), with cohort AC 5000.
      { anchor: "reference alleles outside the max subpopulation", block: "subpop", at: { 19: [{}, cohort("5000", "6995")], 20: [{}, cohort("5000", "6996")], 0: [{}, cohort("5000", "6976")] } },
      { anchor: "participants called outside the max subpopulation", block: "subpop", at: { 19: [{}, cohort("24", "2038")], 20: [{}, cohort("24", "2040")], 0: [{}, cohort("24", "2000")] } },
    ];

    it.each(cases)("$anchor", ({ block, at }) => {
      const an = block === "matched" ? "filtered_an" : "aou_max_subpop_an";
      const [cells19, known19 = COHORT] = at[19];
      const [cells20, known20 = COHORT] = at[20];
      const [cells0, known0 = COHORT] = at[0];
      expect(masked(cells19, known19)[an]).toBe("suppressed");
      expect(masked(cells20, known20)[an]).toBe(cells20[an] ?? row()[HEADER.indexOf(an)]);
      expect(masked(cells0, known0)[an]).toBe(cells0[an] ?? row()[HEADER.indexOf(an)]);
    });

    it("suppresses every cell of the block, zeros and n/a included, and leaves the other block alone", () => {
      // An interval of "n/a" says the counts allow only one table, so it goes too.
      const result = masked({ n_homalt: "19", filtered_ac: "98", clinvar_plp_in_trans: "0", odds_ratio_ci_high: "n/a" });
      expect(pick(result, MATCHED_COLUMNS)).toEqual(Array(9).fill("suppressed"));
      expect(pick(result, SUBPOP_COLUMNS)).toEqual(["24", "2000", "0.012000"]);
      expect(result).toMatchObject({ gnomad_max_subpop_ac: "5", gnomad_max_subpop_an: "30" });
    });
  });

  describe("cases from review", () => {
    it("doesn't tell an in-trans count of 20 from 1 to 19 under 21 heterozygotes", () => {
      // 21 − 20 = 1 heterozygote without one in trans: the whole block goes, so nothing tells it apart.
      const inTrans = (plp: string) =>
        masked({ n_het: "21", n_homalt: "0", filtered_ac: "21", clinvar_plp_in_trans: plp, filtered_an: "1000" });
      expect(pick(inTrans("20"), MATCHED_COLUMNS)).toEqual(Array(9).fill("suppressed"));
      expect(pick(inTrans("19"), MATCHED_COLUMNS)).toEqual(pick(inTrans("20"), MATCHED_COLUMNS));
    });

    it("hides the matched block when 1 reference allele is left outside it", () => {
      // 300 homozygotes and 201 heterozygotes: AC 801 of 1800. Outside, (2000 − 1800) − (1000 − 801) = 1.
      const result = masked(
        { filtered_ac: "801", filtered_an: "1800", n_homalt: "300", n_het: "201", clinvar_plp_in_trans: "25" },
        cohort("1000", "2000"),
      );
      expect(pick(result, MATCHED_COLUMNS)).toEqual(Array(9).fill("suppressed"));
    });

    it("gives the same row for every AC the hiding could stand for, so which rule fired tells nothing", () => {
      // 480 heterozygotes of 500 called, cohort-wide AC 499: 19 alternate alleles outside. 481 would
      // instead leave 19 called without the variant; both now read the same.
      const heterozygotes = (het: string) =>
        maskSmallCounts(HEADER, row({ n_het: het, filtered_ac: het, n_homalt: "0", clinvar_plp_in_trans: "0" }), cohort("499", "2000"));
      expect(heterozygotes("480")).toEqual(heterozygotes("481"));
    });
  });

  describe("readerCanPin: a small AC is suppressed where the shown counts leave it one value", () => {
    // 19 heterozygotes of 1800 alleles. Outside the group: 200 alleles, and cohort AC − AC of them
    // alternate, so AC is at least cohort AC − 200.
    const nineteen = { filtered_ac: "19", n_het: "19", n_homalt: "0", clinvar_plp_in_trans: "0", filtered_an: "1800" };

    it("suppresses it when only one AC fits", () => {
      // AC ≥ 219 − 200 = 19: "<20" could only be 19.
      expect(masked(nineteen, cohort("219", "2000")).filtered_ac).toBe("suppressed");
      // AC ≥ 18: 18 or 19, so "<20" stands.
      expect(masked(nineteen, cohort("218", "2000")).filtered_ac).toBe("<20");
    });

    it("counts an odd allele left over on chrX as a participant without the variant", () => {
      // 20 homozygotes and 20 heterozygotes hold 80 of 81 alleles: the last is exactly one man.
      const chrX = (an: string, hom: string, het: string) =>
        pick(
          masked({ filtered_an: an, n_homalt: hom, n_het: het, filtered_ac: String(2 * +hom + +het), clinvar_plp_in_trans: "0" }, cohort("100", "1000")),
          MATCHED_COLUMNS,
        );
      expect(chrX("81", "20", "20")).toEqual(Array(9).fill("suppressed"));
      // 20 heterozygotes in AN 41: the same, one allele over.
      expect(chrX("41", "0", "20")).toEqual(Array(9).fill("suppressed"));
      // 39 alleles over is at least 20 people, which is allowed.
      expect(chrX("119", "20", "20")[1]).toBe("119");
    });

    it("doesn't show the max subpopulation at all when the shown counts give the cohort's genotype split", () => {
      // Cohort-wide 40 / 400, all 40 alternate alleles in 20 matched homozygotes: every carrier in the
      // cohort is homozygous, so the subpopulation's AC is even. The max-AF floor leaves 18 or 19: 18.
      const subpop = { aou_max_subpop_ac: "18", aou_max_subpop_an: "180", aou_max_subpop_af: "0.100000" };
      const everyCarrier = { filtered_ac: "40", filtered_an: "360", n_homalt: "20", n_het: "0", clinvar_plp_in_trans: "0" };
      const result = masked({ ...subpop, ...everyCarrier }, cohort("40", "400"));
      expect(pick(result, SUBPOP_COLUMNS)).toEqual(Array(3).fill("suppressed"));
      expect(pick(result, ["filtered_ac", "filtered_an", "n_homalt", "n_het"])).toEqual(["40", "360", "20", "0"]);
      // With heterozygotes too, the split says less, but it's still the whole cohort's: suppressed.
      // Cohort-wide 80 / 400 in 20 homozygotes and 40 heterozygotes; AN 90 leaves the floor at 18.
      const mixed = { filtered_ac: "80", filtered_an: "360", n_homalt: "20", n_het: "40", clinvar_plp_in_trans: "0" };
      const smallSubpop = { aou_max_subpop_ac: "18", aou_max_subpop_an: "90", aou_max_subpop_af: "0.200000" };
      expect(masked({ ...smallSubpop, ...mixed }, cohort("80", "400")).aou_max_subpop_ac).toBe("suppressed");
      // Exact, too: with every carrier homozygous, an AC of 20 is exactly 10 people.
      const exactSubpop = { aou_max_subpop_ac: "20", aou_max_subpop_an: "180", aou_max_subpop_af: "0.111111" };
      expect(pick(masked({ ...exactSubpop, ...everyCarrier }, cohort("40", "400")), SUBPOP_COLUMNS)).toEqual(Array(3).fill("suppressed"));
      // And with heterozygotes too, where 20 is 10 to 20 people: the block goes whatever the split.
      expect(masked({ ...exactSubpop, ...mixed }, cohort("80", "400")).aou_max_subpop_ac).toBe("suppressed");
      // With 20 alternate alleles outside the group, nothing is known of how they split: both stand.
      expect(masked({ ...subpop, ...everyCarrier }, cohort("60", "600")).aou_max_subpop_ac).toBe("<20");
      expect(pick(masked({ ...exactSubpop, ...everyCarrier }, cohort("60", "600")), SUBPOP_COLUMNS)).toEqual(["20", "180", "0.111111"]);
      // The mirror case: cohort-wide 80 / 400 leaves 40 alleles outside, all 40 alternate. Everyone
      // outside is homozygous, and so is everyone inside, so an exact AC of 20 is exactly 10 people.
      const quarterSubpop = { aou_max_subpop_ac: "20", aou_max_subpop_an: "100", aou_max_subpop_af: "0.200000" };
      const noReferenceOutside = masked({ ...quarterSubpop, ...everyCarrier }, cohort("80", "400"));
      expect(pick(noReferenceOutside, SUBPOP_COLUMNS)).toEqual(Array(3).fill("suppressed"));
      expect(pick(noReferenceOutside, ["filtered_ac", "filtered_an", "n_homalt", "n_het"])).toEqual(["40", "360", "20", "0"]);
      // 20 of each left outside: they could be heterozygotes, so the split isn't known and it stands.
      expect(pick(masked({ ...quarterSubpop, ...everyCarrier }, cohort("60", "400")), SUBPOP_COLUMNS)).toEqual(["20", "100", "0.200000"]);
    });

    it("checks the public cohort-wide AN on its own when the cohort-wide AC is hidden", () => {
      // Cohort-wide AC 5 isn't public, but AN 1000 is: (1000 − 990) / 2 = 5 participants called outside.
      const noCarriers = { filtered_ac: "0", n_homalt: "0", n_het: "0", clinvar_plp_in_trans: "0", filtered_af: "0.0000" };
      expect(pick(masked({ ...noCarriers, filtered_an: "990" }, cohort("5", "1000")), MATCHED_COLUMNS)).toEqual(Array(9).fill("suppressed"));
      // 20 outside is allowed; the odds ratio still goes, since it's computed from the hidden AC.
      expect(masked({ ...noCarriers, filtered_an: "960" }, cohort("5", "1000"))).toMatchObject({
        filtered_an: "960",
        filtered_ac: "0",
        odds_ratio: "suppressed",
      });
      // The same for the max subpopulation, where it decides between "<20" and suppressing it.
      const subpop = (an: string) => pick(masked({ aou_max_subpop_ac: "5", aou_max_subpop_an: an }, cohort("5", "1000")), SUBPOP_COLUMNS);
      expect(subpop("990")).toEqual(Array(3).fill("suppressed"));
      expect(subpop("960")).toEqual(["<20", "960", "<0.020834"]);
    });

    it("counts the max subpopulation's AF as at least the cohort-wide AF", () => {
      // Cohort-wide AF 100 / 1000 = 0.1. With AN 190 the AC is at least 19: "<20" could only be 19.
      const subpop = (an: string) => masked({ aou_max_subpop_ac: "19", aou_max_subpop_an: an }, cohort("100", "1000"));
      expect(pick(subpop("190"), SUBPOP_COLUMNS)).toEqual(Array(3).fill("suppressed"));
      // With AN 180 it's at least 18: 18 or 19, so "<20" stands.
      expect(pick(subpop("180"), SUBPOP_COLUMNS)).toEqual(["<20", "180", "<0.111112"]);
    });

    it("suppresses it when a count it can't change is small", () => {
      // (1030 − 1000) / 2 = 15 participants outside, whatever the AC.
      expect(masked({ ...nineteen, filtered_an: "1000" }, cohort("100", "1030")).filtered_ac).toBe("suppressed");
    });
  });

  describe("cohort-wide counts", () => {
    const noCarriers = { filtered_ac: "0", n_het: "0", n_homalt: "0", clinvar_plp_in_trans: "0", filtered_af: "0.0000" };
    const oddsRatio = (result: Record<string, string>) => pick(result, ["odds_ratio", "odds_ratio_ci_low", "odds_ratio_ci_high"]);

    it("hides the odds ratio unless the cohort-wide counts it's computed from are public", () => {
      // A cohort-wide AC of 1 to 19 isn't public, and even with no matched carriers the interval
      // would give it back. Without the counts, the masker can't tell, so it hides it too.
      expect(oddsRatio(masked(noCarriers, cohort("5", "24000")))).toEqual(Array(3).fill("suppressed"));
      expect(oddsRatio(masked(noCarriers, {}))).toEqual(Array(3).fill("suppressed"));
      expect(masked(noCarriers, cohort("5", "24000"))).toMatchObject({ filtered_ac: "0", filtered_af: "0.0000" });
      // 0 and 20 are public.
      expect(oddsRatio(masked(noCarriers, cohort("0", "24000")))).toEqual(["4.381", "2.718", "7.007"]);
      expect(oddsRatio(masked({ filtered_ac: "3", n_het: "3", n_homalt: "0", clinvar_plp_in_trans: "0" }, cohort("20", "24000")))).toEqual(
        Array(3).fill(expect.stringMatching(/^\[/)),
      );
    });

    it("checks against them without writing them out", () => {
      const values = maskSmallCounts(HEADER, row(), COHORT);
      expect(values).not.toContain("500");
      expect(values).not.toContain("48000");
    });
  });

  describe("plumbing", () => {
    it("suppresses a block with a count it can't read as a whole number, rather than letting it through", () => {
      for (const malformed of ["3.0", " 3", "-3", "1,234", "", "null"]) {
        expect(pick(masked({ n_het: malformed }), MATCHED_COLUMNS), malformed).toEqual(Array(9).fill("suppressed"));
      }
      const subpop = masked({ aou_max_subpop_an: "2,000" });
      expect(pick(subpop, SUBPOP_COLUMNS)).toEqual(Array(3).fill("suppressed"));
      expect(subpop.filtered_ac).toBe("102");
    });

    it("leaves a block of n/a alone, and an in-trans count of n/a on its own", () => {
      const noFilter = Object.fromEntries(MATCHED_COLUMNS.map((column) => [column, "n/a"]));
      expect(pick(masked(noFilter), MATCHED_COLUMNS)).toEqual(Array(9).fill("n/a"));
      expect(masked({ clinvar_plp_in_trans: "n/a" })).toMatchObject({ clinvar_plp_in_trans: "n/a", n_het: "60", filtered_ac: "102" });
      expect(masked({ ...noFilter, aou_max_subpop_ac: "3" }, RARE).aou_max_subpop_ac).toBe("<20");
    });

    it("lists every column it masks", () => {
      expect([...MASKED_COLUMNS].sort()).toEqual([...MATCHED_COLUMNS, ...SUBPOP_COLUMNS].sort());
    });

    it("refuses a row that doesn't match the header", () => {
      expect(() => maskSmallCounts(HEADER, ["1-1-A-G"])).toThrow(`1 cells for ${HEADER.length} columns`);
    });
  });

  // These try tens of thousands of tables each, so they get room beyond the default 5 seconds for
  // slower CI machines (about 1 second each locally).
  describe("no reader can work out a small count", { timeout: 30_000 }, () => {
    // Plays every reader at once: for a small public cohort, tries every matched (or subpopulation)
    // genotype table that fits it, masks each, and groups the tables by the row they give. Within a
    // group a reader can't tell the tables apart, so a count that's the same, and small, across a
    // whole group is one they could work out. The anchors are written out here again, on purpose.
    const small = (n: number, limit = 20) => n >= 1 && n < limit;

    /** Adds a table to the group its row reads as, in place: copying the group each time is quadratic. */
    function add(groups: Map<string, number[][]>, shown: string, table: number[]) {
      const group = groups.get(shown);
      if (group) group.push(table);
      else groups.set(shown, [table]);
    }

    function pinned(groups: Map<string, number[][]>, counts: (table: number[]) => [string, number, number?][]) {
      const found: string[] = [];
      for (const [shown, tables] of groups) {
        const byName = new Map<string, { values: Set<number>; limit: number }>();
        for (const table of tables) {
          for (const [name, value, limit = 20] of counts(table)) {
            const entry = byName.get(name) ?? { values: new Set<number>(), limit };
            entry.values.add(value);
            byName.set(name, entry);
          }
        }
        for (const [name, { values, limit }] of byName) {
          const [value] = values;
          if (values.size === 1 && small(value, limit)) found.push(`${name} = ${value} from ${shown}`);
        }
      }
      return found;
    }

    /** Pins a reader could find in the matched block, for each cohort-wide context. */
    function matchedPins(contexts: { cohortAc: number; cohortAn: number; maxAn: number }[]) {
      const found: string[] = [];
      for (const { cohortAc, cohortAn, maxAn } of contexts) {
        const acPublic = cohortAc === 0 || cohortAc >= 20;
        const groups = new Map<string, number[][]>();
        for (let an = 0; an <= maxAn; an++) {
          for (let hom = 0; 2 * hom <= an; hom++) {
            for (let het = 0; 2 * hom + het <= an && hom + het <= Math.ceil(an / 2); het++) {
              const ac = 2 * hom + het;
              if (acPublic && (ac > cohortAc || cohortAc - ac > cohortAn - an)) continue;
              const cells = { filtered_ac: String(ac), filtered_an: String(an), filtered_af: an ? (ac / an).toFixed(4) : "n/a", n_homalt: String(hom), n_het: String(het), clinvar_plp_in_trans: "n/a", odds_ratio: "n/a", odds_ratio_ci_low: "n/a", odds_ratio_ci_high: "n/a" };
              const shown = pick(masked(cells, cohort(String(cohortAc), String(cohortAn))), MATCHED_COLUMNS).join("|");
              add(groups, shown, [ac, an, hom, het]);
            }
          }
        }
        found.push(
          ...pinned(groups, ([ac, an, hom, het]) => [
            ["AC", ac],
            ["AN", an, 40],
            ["homozygotes", hom],
            ["heterozygotes", het],
            ["called without", Math.ceil(an / 2 - hom - het)],
            ...(acPublic ? ([["alternate outside", cohortAc - ac], ["reference outside", cohortAn - an - (cohortAc - ac)]] as [string, number][]) : []),
            ["called outside", Math.ceil((cohortAn - an) / 2)],
          ]).map((pin) => `cohort ${cohortAc}/${cohortAn}: ${pin}`),
        );
      }
      return found;
    }

    it("from the matched block", () => {
      // A small cohort reaches each limit: AN 40, AC 20, and 20 left over. 5 and 19 aren't public:
      // there, the reader knows only the cohort-wide AN.
      expect(matchedPins([0, 5, 19, 20, 21, 22, 40, 43, 44, 63, 64].map((cohortAc) => ({ cohortAc, cohortAn: 64, maxAn: 64 })))).toEqual([]);
    });

    it("from inside the matched block, odd chrX ANs included", () => {
      // In the small cohort, most groups of AN 26 or more leave under 20 people outside and are hidden
      // for that. A bigger one, with its AC hidden so only its AN counts, reaches what's inside the group.
      expect(matchedPins([{ cohortAc: 5, cohortAn: 130, maxAn: 90 }])).toEqual([]);
    });

    it("from the in-trans split, with the rest of the block fixed", () => {
      const found: string[] = [];
      for (const an of [40, 42, 60, 120]) {
        const groups = new Map<string, number[][]>();
        for (let het = 0; het <= an / 2; het++) {
          for (let inTrans = 0; inTrans <= het; inTrans++) {
            const cells = { filtered_ac: String(het), filtered_an: String(an), n_homalt: "0", n_het: String(het), clinvar_plp_in_trans: String(inTrans) };
            // No cohort-wide counts: this is about the split alone, and the odds-ratio ranges would only slow it.
            const shown = pick(masked(cells, {}), MATCHED_COLUMNS).join("|");
            add(groups, shown, [het, inTrans]);
          }
        }
        found.push(...pinned(groups, ([het, inTrans]) => [["heterozygotes", het], ["in trans", inTrans], ["without", het - inTrans]]).map((pin) => `AN ${an}: ${pin}`));
      }
      expect(found).toEqual([]);
    });

    it("from the max subpopulation", () => {
      const cohortAn = 120;
      const found: string[] = [];
      for (const cohortAc of [0, 5, 19, 20, 21, 30, 60, 99, 100, 119, 120]) {
        const acPublic = cohortAc === 0 || cohortAc >= 20;
        const groups = new Map<string, number[][]>();
        for (let an = 0; an <= cohortAn; an++) {
          for (let ac = 0; ac <= an; ac++) {
            // What the reader knows of the cohort-wide AC: nothing, when it's hidden.
            if (acPublic && (ac > cohortAc || cohortAc - ac > cohortAn - an)) continue;
            // It's the max subpopulation, so its AF is at least the cohort-wide AF, the average of them all.
            if (acPublic && ac * cohortAn < cohortAc * an) continue;
            const cells = { aou_max_subpop_ac: String(ac), aou_max_subpop_an: String(an), aou_max_subpop_af: an ? (ac / an).toFixed(6) : "n/a" };
            const shown = pick(masked(cells, cohort(String(cohortAc), String(cohortAn))), SUBPOP_COLUMNS).join("|");
            add(groups, shown, [ac, an]);
          }
        }
        found.push(
          ...pinned(groups, ([ac, an]) => [
            ["AC", ac],
            ["AN", an, 40],
            ["reference", an - ac],
            ...(acPublic ? ([["alternate outside", cohortAc - ac], ["reference outside", cohortAn - an - (cohortAc - ac)]] as [string, number][]) : []),
            ["called outside", Math.ceil((cohortAn - an) / 2)],
          ]).map((pin) => `cohort ${cohortAc}/${cohortAn}: ${pin}`),
        );
      }
      expect(found).toEqual([]);
    });
  });
});
