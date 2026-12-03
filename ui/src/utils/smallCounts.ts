// The All of Us Data and Statistics Dissemination Policy (2020-04-27): "No participant count of 1
// to 20 can be published or distributed directly (a count of 0 is permitted)", and "No data or
// statistics can be reported that allow a participant count of 1 to 20 to be derived from other
// reported cells or information ... This includes the use of percentages or other mathematical
// formulas". The TSV export leaves the workspace, so its rows go through maskSmallCounts first.
//
// We've since been told a count of exactly 20 may be reported, so only 1 to 19 is hidden: every
// "small" below means 1 to 19.
//
// Three kinds of cell are hidden:
// - A count of 1 up to (not including) its limit, shown as "<20" (or "<40" for allele numbers; see
//   below).
// - A count that is above the limit but would let a hidden one be worked out from the others,
//   shown as "suppressed": AC = 2 × homozygotes + heterozygotes, so if any of those three is
//   hidden, all three are.
// - Counts whose difference is a participant count no column holds (see COMPLEMENTS), also
//   "suppressed" when that difference is 1 to 19:
//   - AN / 2 − homozygotes − heterozygotes: called participants who don't carry the variant. AN and
//     the genotype counts hide together; hiding AN alone wouldn't do, since anyone who knows the
//     matched cohort's size gets nearly the same figure from it.
//   - Heterozygotes − P/LP in trans: carriers without a ClinVar P/LP variant on the other allele.
//     Hiding the in-trans count is enough, and nothing else is computed from it.
//   - Max-subpopulation AN − AC: the subpopulation's reference alleles. 1 to 19 of them means 1 to
//     19 participants carry one (exactly one heterozygote, when it's 1). Hiding AC is enough; its AF
//     goes with it. The matched figures need no such check: there, a small number of reference
//     alleles means a small heterozygote or homozygous-reference count, which is caught above.
// - A frequency or odds ratio computed from a hidden count (AF = AC / AN), also "suppressed".
//
// Only All of Us figures are masked; gnomAD's are public and stay exact.

/** The smallest participant count that may be reported exactly; 1 up to this is hidden. */
export const PARTICIPANT_LIMIT = 20;
/** Every participant contributes two alleles, so an allele number under 40 is 19 or fewer people. */
export const ALLELE_NUMBER_LIMIT = 2 * PARTICIPANT_LIMIT;
export const SUPPRESSED = "suppressed";

/** Each All of Us count column, and the smallest value it may show; 1 up to that is hidden. */
const COUNT_LIMITS: Readonly<Record<string, number>> = {
  aou_max_subpop_ac: PARTICIPANT_LIMIT,
  aou_max_subpop_an: ALLELE_NUMBER_LIMIT,
  filtered_ac: PARTICIPANT_LIMIT,
  filtered_an: ALLELE_NUMBER_LIMIT,
  n_homalt: PARTICIPANT_LIMIT,
  n_het: PARTICIPANT_LIMIT,
  clinvar_plp_in_trans: PARTICIPANT_LIMIT,
};

/** A participant count no column holds, but which follows from the ones that do. */
interface Complement {
  /** The columns it's worked out from, all of which must be exact counts. */
  from: readonly string[];
  /** The count, given those columns' values in the same order. */
  count: (values: number[]) => number;
  /** What's hidden when the count is 1 to 19: enough that it can no longer be worked out. */
  hides: readonly string[];
}

const COMPLEMENTS: readonly Complement[] = [
  {
    // Homozygous-reference: the called participants who don't carry the variant. On chrX, where men
    // carry one allele, AN / 2 overstates the participants called, so this errs towards hiding.
    // Hides every input, and the AC they give back.
    from: ["filtered_an", "n_homalt", "n_het"],
    count: ([an, hom, het]) => an / 2 - hom - het,
    hides: ["filtered_an", "n_homalt", "n_het", "filtered_ac"],
  },
  {
    // Heterozygotes without a P/LP variant in trans. Only a heterozygote has another allele to
    // carry one on, so the in-trans participants are a subset of the heterozygotes.
    from: ["n_het", "clinvar_plp_in_trans"],
    count: ([het, inTrans]) => het - inTrans,
    hides: ["clinvar_plp_in_trans"],
  },
  {
    // The max subpopulation's reference alleles, carried by between half that many participants
    // and that many. Present in every export, with or without a phenotype filter.
    from: ["aou_max_subpop_an", "aou_max_subpop_ac"],
    count: ([an, ac]) => an - ac,
    hides: ["aou_max_subpop_ac"],
  },
];

/** Counts tied by a sum: any one of them can be worked out from the rest, so they hide together. */
const LINKED_COUNTS: readonly (readonly string[])[] = [["filtered_ac", "n_het", "n_homalt"]];

/** Columns computed from counts, and the counts each would reveal. */
const DERIVED_FROM: Readonly<Record<string, readonly string[]>> = {
  aou_max_subpop_af: ["aou_max_subpop_ac", "aou_max_subpop_an"],
  filtered_af: ["filtered_ac", "filtered_an"],
  // Matched against the rest of the cohort. With the cohort-wide AC and AN, which are public, and
  // the matched AN, only one matched AC gives this odds ratio, so it gives the AC back.
  odds_ratio: ["filtered_ac", "filtered_an"],
  // The interval's bounds follow from the same counts the odds ratio does, so they give AC back too.
  odds_ratio_ci_low: ["filtered_ac", "filtered_an"],
  odds_ratio_ci_high: ["filtered_ac", "filtered_an"],
};

const isCount = (cell: string) => /^\d+$/.test(cell);
/** The export's placeholder for a figure that doesn't apply, which reveals nothing. */
const NOT_APPLICABLE = "n/a";

/**
 * One TSV row with every disclosive All of Us figure hidden. `header` names the columns in the
 * same order as `values`; cells that aren't figures (e.g. "n/a") are left alone.
 */
export function maskSmallCounts(header: readonly string[], values: readonly string[]): string[] {
  if (header.length !== values.length) {
    throw new Error(`TSV row has ${values.length} cells for ${header.length} columns`);
  }
  const cells = new Map(header.map((column, index) => [column, values[index]]));
  const hidden = new Set<string>();

  // 1. Small counts. Zero is allowed.
  for (const [column, limit] of Object.entries(COUNT_LIMITS)) {
    const cell = cells.get(column);
    if (cell === undefined || !isCount(cell)) continue;
    const count = Number(cell);
    if (count >= 1 && count < limit) {
      cells.set(column, `<${limit}`);
      hidden.add(column);
    }
  }

  // 2. Counts that give away a small complement. Only exact figures can: if any input is already
  //    hidden or missing, the complement can't be worked out.
  for (const { from, count, hides } of COMPLEMENTS) {
    const inputs = from.map((column) => cells.get(column));
    if (!inputs.every((cell) => cell !== undefined && isCount(cell))) continue;
    const complement = count(inputs.map(Number));
    if (complement < 1 || complement >= PARTICIPANT_LIMIT) continue;
    for (const column of hides) {
      const cell = cells.get(column);
      if (hidden.has(column) || cell === undefined || !isCount(cell) || cell === "0") continue;
      cells.set(column, SUPPRESSED);
      hidden.add(column);
    }
  }

  // 3. Counts that would give a hidden one back. A zero stays: it can't reveal anything the
  //    hidden counts don't already cover.
  for (const group of LINKED_COUNTS) {
    if (!group.some((column) => hidden.has(column))) continue;
    for (const column of group) {
      const cell = cells.get(column);
      if (hidden.has(column) || cell === undefined || !isCount(cell) || cell === "0") continue;
      cells.set(column, SUPPRESSED);
      hidden.add(column);
    }
  }

  // 4. Figures computed from a hidden count.
  for (const [column, sources] of Object.entries(DERIVED_FROM)) {
    const cell = cells.get(column);
    // Anything but "n/a" is hidden, whatever its form ("0.0720", "1.2e-7", "Inf"), so no
    //    format of a figure slips past.
    if (cell === undefined || cell === NOT_APPLICABLE) continue;
    if (sources.some((source) => hidden.has(source))) cells.set(column, SUPPRESSED);
  }

  return header.map((column) => cells.get(column)!);
}
