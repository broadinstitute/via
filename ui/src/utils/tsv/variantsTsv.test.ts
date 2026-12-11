import { describe, expect, it } from "vitest";
import type { AnnotatedCohortVariant, CohortVariantRow, FilteredVariantRow } from "../../types/results";
import { mergeVariantRows } from "../comparison";
import { MASKED_COLUMNS } from "./smallCounts";
import { computeEnrichment } from "../statistics";
import { buildVariantsTsv, TSV_HEADER } from "./variantsTsv";

// In All of Us, but not in gnomAD.
const IN_AOU_ONLY: AnnotatedCohortVariant = {
  annotated: true,
  variant: "2-122517541-C-G",
  gene: "LDLR",
  consequence: "Missense",
  proteinChange: "p.Arg123Gly",
  aouSubpopulation: "AFR",
  aouAf: 0.012,
  aouAc: 24,
  aouAn: 2000,
  aouPopulations: [{ population: "AFR", af: 0.012, ac: 24, an: 2000 }],
  aouAllAf: 0.0012,
  aouAllAc: 28,
  aouAllAn: 24000,
  gnomadSubpopulation: null,
  gnomadAf: null,
  gnomadAc: null,
  gnomadAn: null,
  gnomadPopulations: [],
  gnomadAllAf: null,
  gnomadAllAc: null,
  gnomadAllAn: null,
  clinvarSignificance: "Pathogenic",
  clinvarStars: 2,
  clinvarHasConflicts: false,
  clinvarConditions: [],
  clinvarLastUpdated: null,
  spliceAi: 0.042,
  plof: null,
  plofFilters: [],
  plofFlags: [],
};

// Two heterozygotes among 98 matched alleles.
const MATCHED: FilteredVariantRow = {
  variant: "2-122517541-C-G",
  gene: "LDLR",
  consequence: "Missense",
  hasStats: true,
  cohortAc: 2,
  cohortAn: 98,
  cohortAf: 0.0204,
  homozygotes: 0,
  heterozygotes: 2,
  clinvarPlpInTrans: 0,
  unsupportedReason: null,
};

/** The exported file as its header and a column → cell map per row, for readable assertions. */
function exported(cohortVariants: CohortVariantRow[], filteredVariants: FilteredVariantRow[]) {
  const [header, ...lines] = buildVariantsTsv(mergeVariantRows(cohortVariants, filteredVariants))
    .trimEnd()
    .split("\n")
    .map((line) => line.split("\t"));
  return { header, rows: lines.map((cells) => Object.fromEntries(header.map((column, i) => [column, cells[i]]))) };
}

describe("buildVariantsTsv", () => {
  it("writes the header, then one line per variant with a cell for every column, ending in a newline", () => {
    const text = buildVariantsTsv(mergeVariantRows([IN_AOU_ONLY], [MATCHED]));
    expect(text.endsWith("\n")).toBe(true);
    const [header, line] = text.trimEnd().split("\n");
    expect(header.split("\t")).toEqual(TSV_HEADER);
    expect(line.split("\t")).toHaveLength(TSV_HEADER.length);
  });

  it("includes every column the masker finds by name, so none can be renamed out of masking", () => {
    expect(MASKED_COLUMNS.filter((column) => !(TSV_HEADER as readonly string[]).includes(column))).toEqual([]);
  });

  it("hides small All of Us counts, giving figures computed from them as ranges", () => {
    const [row] = exported([IN_AOU_ONLY], [MATCHED]).rows;
    // The counts are hidden, and the figures computed from them are given only as the ranges
    // AC = 1 to 19 would give, which reveal no more than "<20".
    expect(row).toMatchObject({ n_het: "<20", filtered_ac: "<20", filtered_af: "<0.2041", n_homalt: "0", filtered_an: "98" });
    for (const column of ["odds_ratio", "odds_ratio_ci_low", "odds_ratio_ci_high"]) {
      expect(row[column]).toMatch(/^\[\S+, \S+\]$/);
    }
  });

  it("checks against the cohort-wide counts, which it doesn't include", () => {
    // The max subpopulation's AF is at least the cohort-wide 220 / 24000, so with AN 2000 its AC is
    // at least 18.3: "<20" could only be 19. At 200 / 24000 it could be 17 to 19.
    const subpop = (aouAllAc: number): AnnotatedCohortVariant => ({ ...IN_AOU_ONLY, aouAc: 19, aouAf: 0.0095, aouAllAc, aouAllAn: 24000 });
    expect(exported([subpop(220)], [MATCHED]).rows[0].aou_max_subpop_ac).toBe("suppressed");
    const { header, rows } = exported([subpop(200)], [MATCHED]);
    expect(rows[0].aou_max_subpop_ac).toBe("<20");
    expect(header).not.toContain("aou_all_ac");
    expect(header).not.toContain("aou_all_an");
  });

  it("gives the odds ratio and 95% interval Review reports, against the rest of the cohort", () => {
    const cohort: AnnotatedCohortVariant = { ...IN_AOU_ONLY, aouAllAc: 280, aouAllAn: 24000 };
    const matched: FilteredVariantRow = { ...MATCHED, cohortAc: 40, cohortAn: 1000, cohortAf: 0.04, heterozygotes: 40 };
    const [row] = exported([cohort], [matched]).rows;

    const { oddsRatio, ci } = computeEnrichment(40, 1000, 280, 24000)!;
    const fourFigures = (value: number) => String(Number(value.toPrecision(4)));
    expect(row.odds_ratio).toBe(fourFigures(oddsRatio));
    expect(row.odds_ratio_ci_low).toBe(fourFigures(ci![0]));
    expect(row.odds_ratio_ci_high).toBe(fourFigures(ci![1]));
    // Columns line up: the interval brackets the estimate.
    expect(Number(row.odds_ratio_ci_low)).toBeLessThan(Number(row.odds_ratio));
    expect(Number(row.odds_ratio_ci_high)).toBeGreaterThan(Number(row.odds_ratio));
  });

  it("writes n/a, not a placeholder 1, when the counts leave the odds ratio undetermined", () => {
    const stats = (ac: number, an: number): FilteredVariantRow => ({
      ...MATCHED,
      cohortAc: ac,
      cohortAn: an,
      cohortAf: ac / an,
      homozygotes: 0,
      heterozygotes: ac,
    });
    const odds = (row: Record<string, string>) => [row.odds_ratio, row.odds_ratio_ci_low, row.odds_ratio_ci_high];

    // Nobody carries the allele, matched or otherwise.
    const [none] = exported([{ ...IN_AOU_ONLY, aouAllAc: 0 }], [stats(0, 1000)]).rows;
    expect(odds(none)).toEqual(["n/a", "n/a", "n/a"]);

    // Every allele is a carrier in both groups (counts large enough to need no masking).
    const [every] = exported([{ ...IN_AOU_ONLY, aouAllAc: 100, aouAllAn: 100 }], [stats(40, 40)]).rows;
    expect(odds(every)).toEqual(["n/a", "n/a", "n/a"]);
  });

  it("writes n/a for everything but the variant when it isn't in All of Us and nobody matched", () => {
    const notInAou: CohortVariantRow = { annotated: false, variant: "7-55181378-G-A" };
    const [row] = exported([notInAou], []).rows;
    expect(row.variant).toBe("7-55181378-G-A");
    expect(Object.entries(row).filter(([column, cell]) => column !== "variant" && cell !== "n/a")).toEqual([]);
  });
});
