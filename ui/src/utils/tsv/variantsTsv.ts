// The Variants table's TSV export: what goes into each column, and the masking every row passes
// through before it leaves the workspace (see smallCounts.ts).

import type { MergedVariantRow } from "../comparison";
import { COHORT_WIDE, maskSmallCounts } from "./smallCounts";
import { computeEnrichment } from "../statistics";

/** The export's columns, in order. smallCounts.ts finds the All of Us figures by these names. */
export const TSV_HEADER = [
  "variant",
  "gene",
  "consequence",
  "protein_change",
  "aou_max_subpop",
  "aou_max_subpop_af",
  "aou_max_subpop_ac",
  "aou_max_subpop_an",
  "gnomad_max_subpop",
  "gnomad_max_subpop_af",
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
  "clinvar_significance",
  "clinvar_stars",
  "spliceai",
  "plof",
] as const;

const NA = "n/a";

/**
 * The whole TSV for these rows: the header, then one line per row with small All of Us counts
 * hidden, ending in a newline.
 */
export function buildVariantsTsv(rows: readonly MergedVariantRow[]): string {
  const lines = rows.map((row) => maskSmallCounts(TSV_HEADER, rowToTsvValues(row), cohortWideCounts(row)).join("\t"));
  return [TSV_HEADER.join("\t"), ...lines].join("\n") + "\n";
}

/** Every column's value for one row, in header order, before masking. */
function rowToTsvValues(row: MergedVariantRow): string[] {
  const { cohort } = row;
  const stats = row.matched;
  const cohortValues = cohort.annotated
    ? [
        cohort.gene,
        cohort.consequence,
        cohort.proteinChange,
        cohort.aouSubpopulation ?? NA,
        cohort.aouAf !== null ? cohort.aouAf.toFixed(6) : NA,
        cohort.aouAc !== null ? String(cohort.aouAc) : NA,
        cohort.aouAn !== null ? String(cohort.aouAn) : NA,
        cohort.gnomadSubpopulation ?? NA,
        cohort.gnomadAf !== null ? cohort.gnomadAf.toFixed(6) : NA,
        cohort.gnomadAc !== null ? String(cohort.gnomadAc) : NA,
        cohort.gnomadAn !== null ? String(cohort.gnomadAn) : NA,
      ]
    : Array(11).fill(NA);
  const annotationValues = cohort.annotated
    ? [
        cohort.clinvarSignificance ?? NA,
        cohort.clinvarStars !== null ? String(cohort.clinvarStars) : NA,
        String(cohort.spliceAi),
        cohort.plof ?? NA,
      ]
    : Array(4).fill(NA);
  const matchedValues = stats
    ? [
        String(stats.cohortAc),
        String(stats.cohortAn),
        stats.cohortAf.toFixed(4),
        String(stats.homozygotes),
        String(stats.heterozygotes),
        String(stats.clinvarPlpInTrans),
        ...tsvOddsRatio(row),
      ]
    : Array(9).fill(NA);
  return [row.variant, ...cohortValues, ...matchedValues, ...annotationValues];
}

/** A statistic for the TSV: four significant figures, or "Inf", which R and pandas read as infinity. */
function tsvStatistic(value: number): string {
  return Number.isFinite(value) ? String(Number(value.toPrecision(4))) : "Inf";
}

/**
 * The odds ratio of the matched participants against the rest of the cohort and its 95% interval,
 * as Review reports them (statistics.ts): [odds ratio, low, high]. All "n/a" where there's nothing
 * to compare, and where the counts allow only one table (nobody carries the allele, or every allele
 * is a carrier): the ratio is then a placeholder 1 with no interval, not an estimate, and the table
 * treats it as unavailable too.
 */
function tsvOddsRatio(row: MergedVariantRow): [string, string, string] {
  const { cohort, matched } = row;
  const enrichment =
    cohort.annotated && matched && cohort.aouAllAc !== null && cohort.aouAllAn !== null
      ? computeEnrichment(matched.cohortAc, matched.cohortAn, cohort.aouAllAc, cohort.aouAllAn)
      : null;
  if (!enrichment?.ci) return [NA, NA, NA];
  const { oddsRatio, ci } = enrichment;
  return [tsvStatistic(oddsRatio), tsvStatistic(ci[0]), tsvStatistic(ci[1])];
}

/**
 * The row's cohort-wide All of Us AC and AN, which the export doesn't include but are public when
 * they're 20 or more: the masker checks the matched figures against them (see smallCounts.ts).
 */
function cohortWideCounts(row: MergedVariantRow): Record<string, string> {
  const { cohort } = row;
  if (!cohort.annotated) return {};
  return {
    ...(cohort.aouAllAc !== null && { [COHORT_WIDE.ac]: String(cohort.aouAllAc) }),
    ...(cohort.aouAllAn !== null && { [COHORT_WIDE.an]: String(cohort.aouAllAn) }),
  };
}
