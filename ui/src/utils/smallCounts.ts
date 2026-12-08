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
// - An AC whose AN is hidden, shown as "suppressed". A hidden AN is under 40, and AC can't exceed
//   it, so a shown AC (20 or more) pins AN to a narrow range: AC = 38 leaves only AN = 38, since an
//   autosomal AN is even, which is exactly 19 participants. Only AC can do this; every participant
//   count in a group of 19 or fewer is already hidden.
//   The in-trans count is held the same way by heterozygotes: it can't exceed them, so a shown
//   in-trans count is a floor on hidden heterozygotes, and goes when they do.
// - A count that is above the limit but would let a hidden one be worked out from the others,
//   shown as "suppressed": AC = 2 × homozygotes + heterozygotes, so if any of those three is
//   hidden, all three are. Once any of them is "suppressed", so are its "<20" ones: mixed labels
//   are bounds ("<20" is 1 to 19, "suppressed" beside it is 20 or more), and with the called
//   participants (AN / 2) or the matched cohort's size they can pin a count exactly. AN = 42,
//   homozygotes 20, heterozygotes 1 would read 21 people, ≥ 20 and 1 to 19: exactly 1. One label
//   says only "not zero", which pins nothing.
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
//   - Cohort-wide AC − matched AC: alternate alleles outside the matched group (an unmatched AC of
//     1 is exactly one heterozygote). Cohort-wide AN − matched AN, halved: participants called
//     outside the group. The cohort-wide counts aren't in the file, but anyone with access can
//     look them up, so the caller passes them in (see COHORT_WIDE). Hiding the matched AC, or AN,
//     is enough; linking and the derived rule take the rest.
// - A frequency or odds ratio computed from a hidden count (AF = AC / AN), also "suppressed",
//   unless it can be given as a range (below).
//
// Ranges. When the only thing hidden behind a frequency or odds ratio is an AC of 1 to 19 -- its
// cell reads exactly "<20" and its AN is shown -- the figure is given as the range those 19 values
// of AC span instead of "suppressed". With AN shown and the cohort-wide counts public, each figure
// is a function of AC alone, so the range says only "AC is 1 to 19", which "<20" already says:
// - an AF as "<" 20 / AN (a true AF is at most 19 / AN), rounded up to the column's decimals;
// - the odds ratio and each end of its interval as "[low, high]" over AC = 1 to 19, rounded
//   outwards to four significant figures.
// Rounding is always outwards, so a printed range is never tighter than the counts allow. Any other
// reason for hiding -- an AC "suppressed" by linking or a complement, a hidden AN -- keeps the figure
// "suppressed": there, a range would narrow what the rules above hide.
//
// Only All of Us figures are masked; gnomAD's are public and stay exact.

import { computeEnrichment } from "./statistics";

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

/** Each count and the count it can't exceed: when that one is hidden, so is this one. */
const BOUNDED_BY: Readonly<Record<string, string>> = {
  aou_max_subpop_ac: "aou_max_subpop_an",
  filtered_ac: "filtered_an",
  clinvar_plp_in_trans: "n_het",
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

/**
 * Cohort-wide All of Us counts that aren't exported but can be looked up, so complements are
 * worked out against them. Pass them as `known` to maskSmallCounts; they're never written out.
 */
export const COHORT_WIDE = { ac: "aou_all_ac", an: "aou_all_an" } as const;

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
  {
    // Alternate alleles outside the matched group. Hiding the matched AC hides the genotype counts
    // linked to it, and the AF and odds ratio computed from it.
    from: [COHORT_WIDE.ac, "filtered_ac"],
    count: ([cohort, matched]) => cohort - matched,
    hides: ["filtered_ac"],
  },
  {
    // Participants called outside the matched group: half their alleles, rounded up so one allele
    // (a man on chrX) counts as a person.
    from: [COHORT_WIDE.an, "filtered_an"],
    count: ([cohort, matched]) => Math.ceil((cohort - matched) / 2),
    hides: ["filtered_an"],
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
 * same order as `values`; cells that aren't figures (e.g. "n/a") are left alone. `known` holds
 * figures a reader can get elsewhere (COHORT_WIDE): they're checked against, never written out.
 */
export function maskSmallCounts(
  header: readonly string[],
  values: readonly string[],
  known: Readonly<Record<string, string>> = {},
): string[] {
  if (header.length !== values.length) {
    throw new Error(`TSV row has ${values.length} cells for ${header.length} columns`);
  }
  const cells = new Map([...Object.entries(known), ...header.map((column, index) => [column, values[index]] as const)]);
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

  // Hides one more cell as "suppressed", unless it's already hidden, a zero, or not a count.
  // Returns whether it did.
  const suppress = (column: string): boolean => {
    const cell = cells.get(column);
    if (hidden.has(column) || cell === undefined || !isCount(cell) || cell === "0") return false;
    cells.set(column, SUPPRESSED);
    hidden.add(column);
    return true;
  };

  // 2–4 can set each other off (heterozygotes hidden by linking hide the in-trans count bounded by
  // them), so they repeat until a pass hides nothing new.
  let changed = true;
  while (changed) {
    changed = false;

    // 2. A count whose bound is hidden, which would give the bound a floor. A zero stays: it
    //    bounds nothing.
    for (const [column, bound] of Object.entries(BOUNDED_BY)) {
      if (hidden.has(bound)) changed = suppress(column) || changed;
    }

    // 3. Counts that give away a small complement. Only exact figures can: if any input is
    //    already hidden or missing, the complement can't be worked out exactly, and step 4's
    //    single label keeps the hidden inputs from bounding it.
    for (const { from, count, hides } of COMPLEMENTS) {
      const inputs = from.map((column) => cells.get(column));
      if (!inputs.every((cell) => cell !== undefined && isCount(cell))) continue;
      const complement = count(inputs.map(Number));
      if (complement < 1 || complement >= PARTICIPANT_LIMIT) continue;
      for (const column of hides) changed = suppress(column) || changed;
    }

    // 4. Counts that would give a hidden one back. A zero stays: it can't reveal anything the
    //    hidden counts don't already cover.
    for (const group of LINKED_COUNTS) {
      if (!group.some((column) => hidden.has(column))) continue;
      for (const column of group) changed = suppress(column) || changed;
    }
  }

  // 4b. One label per linked group: once any member is "suppressed", its "<20" members are too, so
  //     the labels can't be read as bounds against each other.
  for (const group of LINKED_COUNTS) {
    if (!group.some((column) => cells.get(column) === SUPPRESSED)) continue;
    for (const column of group) {
      if (cells.get(column)?.startsWith("<")) cells.set(column, SUPPRESSED);
    }
  }

  // 5. Figures computed from a hidden count.
  for (const [column, sources] of Object.entries(DERIVED_FROM)) {
    const cell = cells.get(column);
    // Anything but "n/a" is hidden, whatever its form ("0.0720", "1.2e-7", "Inf"), so no
    //    format of a figure slips past.
    if (cell === undefined || cell === NOT_APPLICABLE) continue;
    if (sources.some((source) => hidden.has(source))) cells.set(column, SUPPRESSED);
  }

  // 6. Ranges in place of "suppressed" where the only thing hidden is an AC of 1 to 19 (see Ranges,
  //    above). Each figure is checked against the final labels, after linking has had its say.
  const smallAc = (column: string) => cells.get(column) === `<${PARTICIPANT_LIMIT}`;
  const exact = (column: string) => {
    const cell = cells.get(column);
    return cell !== undefined && isCount(cell) ? Number(cell) : null;
  };

  for (const { af, ac, an, decimals } of FREQUENCY_BOUNDS) {
    const alleles = exact(an);
    if (cells.get(af) !== SUPPRESSED || !smallAc(ac) || alleles === null || alleles <= 0) continue;
    cells.set(af, `<${roundUp(PARTICIPANT_LIMIT / alleles, decimals)}`);
  }

  const matchedAn = exact("filtered_an");
  const cohortAc = exact(COHORT_WIDE.ac);
  const cohortAn = exact(COHORT_WIDE.an);
  if (smallAc("filtered_ac") && matchedAn !== null && cohortAc !== null && cohortAn !== null) {
    const spans = oddsRatioSpans(matchedAn, cohortAc, cohortAn);
    for (const [column, span] of Object.entries(spans)) {
      if (cells.get(column) === SUPPRESSED && span) cells.set(column, span);
    }
  }

  return header.map((column) => cells.get(column)!);
}

/** Frequency columns that can be bounded, the counts they're computed from, and the decimals they're written with. */
const FREQUENCY_BOUNDS = [
  { af: "aou_max_subpop_af", ac: "aou_max_subpop_ac", an: "aou_max_subpop_an", decimals: 6 },
  { af: "filtered_af", ac: "filtered_ac", an: "filtered_an", decimals: 4 },
] as const;

/**
 * `value` rounded up to `decimals` places, written with them. The tolerance only keeps float noise
 * (0.01 × 10⁶ = 10000.000000000002) from adding a digit; the bound it rounds, 20 / AN, sits a whole
 * 1 / AN above the largest true AF, far more than the tolerance takes off.
 */
function roundUp(value: number, decimals: number): string {
  const scale = 10 ** decimals;
  return (Math.ceil(value * scale - 1e-9) / scale).toFixed(decimals);
}

/** `value` rounded outwards to four significant figures: down for a range's low end, up for its high. */
function roundOut(value: number, direction: "down" | "up"): string {
  if (!Number.isFinite(value)) return "Inf";
  if (value === 0) return "0";
  const magnitude = 10 ** (Math.floor(Math.log10(Math.abs(value))) - 3);
  const rounded = (direction === "down" ? Math.floor(value / magnitude) : Math.ceil(value / magnitude)) * magnitude;
  return String(Number(rounded.toPrecision(4)));
}

/**
 * The odds ratio and its interval's ends, each as the "[low, high]" range it takes over every
 * matched AC of 1 to 19 the other counts allow. Null for a column no AC in that range gives a value.
 */
function oddsRatioSpans(matchedAn: number, cohortAc: number, cohortAn: number): Record<string, string | null> {
  const values: Record<"odds_ratio" | "odds_ratio_ci_low" | "odds_ratio_ci_high", number[]> = {
    odds_ratio: [],
    odds_ratio_ci_low: [],
    odds_ratio_ci_high: [],
  };
  for (let ac = 1; ac < PARTICIPANT_LIMIT; ac++) {
    const enrichment = computeEnrichment(ac, matchedAn, cohortAc, cohortAn);
    if (!enrichment) continue;
    values.odds_ratio.push(enrichment.oddsRatio);
    if (enrichment.ci) {
      values.odds_ratio_ci_low.push(enrichment.ci[0]);
      values.odds_ratio_ci_high.push(enrichment.ci[1]);
    }
  }
  const span = (list: number[]) =>
    list.length === 0 ? null : `[${roundOut(Math.min(...list), "down")}, ${roundOut(Math.max(...list), "up")}]`;
  return {
    odds_ratio: span(values.odds_ratio),
    odds_ratio_ci_low: span(values.odds_ratio_ci_low),
    odds_ratio_ci_high: span(values.odds_ratio_ci_high),
  };
}
