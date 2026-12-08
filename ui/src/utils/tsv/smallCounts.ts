// The All of Us Data and Statistics Dissemination Policy (2020-04-27): "No participant count of 1
// to 20 can be published or distributed directly (a count of 0 is permitted)", and "No data or
// statistics can be reported that allow a participant count of 1 to 20 to be derived from other
// reported cells or information ... This includes the use of percentages or other mathematical
// formulas". The TSV export leaves the workspace, so its rows go through maskSmallCounts first.
// What matters is what a reader could work out from the file and public information, not from
// what only someone with workspace access can see.
//
// We've since been told a count of exactly 20 may be reported, so only 1 to 19 is hidden: every
// "small" below means 1 to 19. A zero is never hidden: it's allowed, and bounds nothing. Only All of
// Us figures are masked; gnomAD's are public and stay exact.
//
// maskSmallCounts works in five steps; the numbers match the comments in the code.
//
// 1. Small counts are shown as "<20", or "<40" for allele numbers (every participant contributes
//    two alleles, so an AN under 40 is 19 or fewer people). A count that isn't a plain whole number
//    or "n/a" is shown as "suppressed": it can't be checked, so it isn't trusted.
//
// Steps 2–4 hide counts that are large but would give a hidden one away. They're shown as
// "suppressed", and they repeat until nothing new is hidden, since each can set the others off.
//
// 2. Bounds (BOUNDED_BY). A count can't exceed its bound, so once the bound is hidden, a shown count
//    is a floor on it. AN < 40 and AC = 38 leave only AN = 38 (an autosomal AN is even): exactly 19
//    participants. Likewise the in-trans count is a floor on the heterozygotes.
// 3. Complements (COMPLEMENTS). Some participant counts no column holds follow from ones that do,
//    e.g. AN / 2 − homozygotes − heterozygotes is the called participants without the variant. When
//    such a count is small, enough inputs are hidden that it can't be worked out. Two of them use
//    the cohort-wide counts (COHORT_WIDE), which aren't in the file but are public when they're 20
//    or more, so the caller passes them in. A smaller one isn't public, so step 1 masks it like
//    any other count: nothing can be worked out against it, and step 5 hides what's computed from it.
//    One label (ONE_LABEL_UNDER). A count hidden this way reads "suppressed", beside "<20" for 1 to
//    19, and the two labels split its hidden values. Under 21 heterozygotes, "suppressed" in trans
//    could only be 20, leaving exactly 1 without; so when the count it's held under is one more
//    than the limit, every hidden value reads "suppressed" (1 to 20), which pins nothing.
// 4. Linked counts (LINKED_COUNTS). AC = 2 × homozygotes + heterozygotes, so if one is hidden, all
//    three are. They also share one label: "<20" (1 to 19) beside "suppressed" (20 or more) is a
//    pair of bounds that, with the participants called, can pin a count exactly. AN = 42,
//    homozygotes 20, heterozygotes 1 would read 21 people, ≥ 20 and 1 to 19: exactly 1.
//
// 5. Derived figures (DERIVED_FROM). A frequency or odds ratio computed from a hidden count would
//    give it back (AF = AC / AN), so it's "suppressed". That includes the odds ratio's cohort-wide
//    counts: computed against a cohort-wide AC of 1 to 19, even a matched AC of 0 gives an interval
//    that only one cohort-wide AC fits. The exception is when the only thing hidden is a matched AC
//    of 1 to 19: its cell reads exactly "<20", and its AN and the cohort-wide counts are shown or
//    public. Then the figure is a function of AC alone, and the range those 19 values of AC span
//    says no more than "<20" does:
//    - an AF as "<" 20 / AN (a true AF is at most 19 / AN), rounded up to the column's decimals;
//    - the odds ratio and each end of its interval as "[low, high]", rounded outwards to four
//      significant figures.
//    Rounding is always outwards, so a printed range is never tighter than the counts allow. An AC
//    "suppressed" by steps 2–4, or a hidden AN, keeps the figure "suppressed": there, a range would
//    narrow what those steps hide.

import { computeEnrichment, type Enrichment } from "../statistics";

/** The smallest participant count that may be reported exactly; 1 up to this is hidden (0 is allowed). */
export const MINIMUM_ALLOWED_PARTICIPANT_COUNT = 20;
/** Every participant contributes two alleles, so an allele number under 40 is 19 or fewer people. */
export const ALLELE_NUMBER_LIMIT = 2 * MINIMUM_ALLOWED_PARTICIPANT_COUNT;
export const SUPPRESSED = "suppressed";

/**
 * Cohort-wide All of Us counts that aren't exported but are public when they're 20 or more, so
 * complements are worked out against them. Pass them as `known` to maskSmallCounts; they're never
 * written out, and one under its limit is masked like an exported count.
 */
export const COHORT_WIDE = { ac: "aou_all_ac", an: "aou_all_an" } as const;

/** Each All of Us count, and the smallest value it may show; 1 up to that is hidden. */
const COUNT_LIMITS: Readonly<Record<string, number>> = {
  aou_max_subpop_ac: MINIMUM_ALLOWED_PARTICIPANT_COUNT,
  aou_max_subpop_an: ALLELE_NUMBER_LIMIT,
  filtered_ac: MINIMUM_ALLOWED_PARTICIPANT_COUNT,
  filtered_an: ALLELE_NUMBER_LIMIT,
  n_homalt: MINIMUM_ALLOWED_PARTICIPANT_COUNT,
  n_het: MINIMUM_ALLOWED_PARTICIPANT_COUNT,
  clinvar_plp_in_trans: MINIMUM_ALLOWED_PARTICIPANT_COUNT,
  [COHORT_WIDE.ac]: MINIMUM_ALLOWED_PARTICIPANT_COUNT,
  [COHORT_WIDE.an]: ALLELE_NUMBER_LIMIT,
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

const COMPLEMENTS: readonly Complement[] = [
  {
    // Homozygous-reference: the called participants who don't carry the variant. AN and the
    // genotype counts hide together; hiding AN alone wouldn't do, since anyone who knows the matched
    // cohort's size gets nearly the same figure from it. On chrX, where men carry one allele, AN / 2
    // overstates the participants called, so this errs towards hiding.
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
    // and that many (exactly one heterozygote, when it's 1). Within the matched group, a small
    // number of reference alleles means a small heterozygote or homozygous-reference count, which
    // is caught already; outside it, the last complement below checks them.
    from: ["aou_max_subpop_an", "aou_max_subpop_ac"],
    count: ([an, ac]) => an - ac,
    hides: ["aou_max_subpop_ac"],
  },
  {
    // Alternate alleles outside the matched group (an unmatched AC of 1 is exactly one
    // heterozygote). Linking and step 5 take the genotype counts, AF and odds ratio with it.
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
  {
    // Reference alleles outside the matched group: its alleles less its alternate alleles. Few of
    // them means few participants there without two copies, as where the reference is the rarer
    // allele (1 is exactly one heterozygote). Hiding the matched AC is enough, as for the
    // alternate alleles above.
    from: [COHORT_WIDE.an, "filtered_an", COHORT_WIDE.ac, "filtered_ac"],
    count: ([cohortAn, matchedAn, cohortAc, matchedAc]) => cohortAn - matchedAn - (cohortAc - matchedAc),
    hides: ["filtered_ac"],
  },
];

/**
 * A count a complement can hide, the shown count it's held under, and its limit. When that count is
 * exactly limit + 1, "suppressed" would mean only the limit itself, so the count takes one label.
 * The max subpopulation's AC needs no entry: its AN is 40 or more whenever it's shown, so
 * "suppressed" there always spans 19 values.
 */
const ONE_LABEL_UNDER: readonly { column: string; under: string; limit: number }[] = [
  { column: "clinvar_plp_in_trans", under: "n_het", limit: MINIMUM_ALLOWED_PARTICIPANT_COUNT },
  { column: "filtered_ac", under: COHORT_WIDE.ac, limit: MINIMUM_ALLOWED_PARTICIPANT_COUNT },
  { column: "filtered_an", under: COHORT_WIDE.an, limit: ALLELE_NUMBER_LIMIT },
];

/** Counts tied by a sum: any one of them can be worked out from the rest, so they hide together. */
const LINKED_COUNTS: readonly (readonly string[])[] = [["filtered_ac", "n_het", "n_homalt"]];

/**
 * Columns computed from an AC and its AN, and any other counts they're computed from. Each
 * odds-ratio figure is matched against the rest of the cohort, so it's computed from the
 * cohort-wide counts too: with those and the matched AN, only one matched AC gives it.
 */
const DERIVED_FROM: Readonly<Record<string, { ac: string; an: string; alsoFrom?: readonly string[] }>> = {
  aou_max_subpop_af: { ac: "aou_max_subpop_ac", an: "aou_max_subpop_an" },
  filtered_af: { ac: "filtered_ac", an: "filtered_an" },
  odds_ratio: { ac: "filtered_ac", an: "filtered_an", alsoFrom: [COHORT_WIDE.ac, COHORT_WIDE.an] },
  odds_ratio_ci_low: { ac: "filtered_ac", an: "filtered_an", alsoFrom: [COHORT_WIDE.ac, COHORT_WIDE.an] },
  odds_ratio_ci_high: { ac: "filtered_ac", an: "filtered_an", alsoFrom: [COHORT_WIDE.ac, COHORT_WIDE.an] },
};

/**
 * Every exported column the rules above read or rewrite. They name columns by string, so a column
 * renamed in the export would silently drop out of masking; the export's tests check each is there.
 */
export const MASKED_COLUMNS: readonly string[] = [
  ...new Set([
    ...Object.keys(COUNT_LIMITS),
    ...Object.entries(BOUNDED_BY).flat(),
    ...COMPLEMENTS.flatMap(({ from, hides }) => [...from, ...hides]),
    ...LINKED_COUNTS.flat(),
    ...ONE_LABEL_UNDER.flatMap(({ column, under }) => [column, under]),
    ...Object.entries(DERIVED_FROM).flatMap(([column, { ac, an, alsoFrom = [] }]) => [column, ac, an, ...alsoFrom]),
  ]),
].filter((column) => !(Object.values(COHORT_WIDE) as string[]).includes(column));

/** The decimals each frequency column is written with, which its bound is rounded up to. */
const AF_DECIMALS: Readonly<Record<string, number>> = { aou_max_subpop_af: 6, filtered_af: 4 };

/** How each odds-ratio column reads its figure from an enrichment; undefined when there's none. */
const ODDS_RATIO_FIGURES: Readonly<Record<string, (enrichment: Enrichment) => number | undefined>> = {
  odds_ratio: (enrichment) => enrichment.oddsRatio,
  odds_ratio_ci_low: (enrichment) => enrichment.ci?.[0],
  odds_ratio_ci_high: (enrichment) => enrichment.ci?.[1],
};

/** The export's placeholder for a figure that doesn't apply, which reveals nothing. */
const NOT_APPLICABLE = "n/a";
const SMALL = `<${MINIMUM_ALLOWED_PARTICIPANT_COUNT}`;

/**
 * One TSV row with every disclosive All of Us figure hidden. `header` names the columns in the
 * same order as `values`; cells that aren't figures (e.g. "n/a") are left alone. `known` holds
 * the cohort-wide counts (COHORT_WIDE): they're checked against, never written out.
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

  /** The column's count, or null if it's missing, hidden, or not a count. */
  const exact = (column: string): number | null => {
    const cell = cells.get(column);
    return cell !== undefined && /^\d+$/.test(cell) ? Number(cell) : null;
  };
  const isHidden = (column: string) => {
    const cell = cells.get(column);
    return cell === SUPPRESSED || cell?.startsWith("<") === true;
  };
  /** Hides a shown, non-zero count as "suppressed". Returns whether it did. */
  const suppress = (column: string): boolean => {
    if (!exact(column)) return false;
    cells.set(column, SUPPRESSED);
    return true;
  };

  // 1. Small counts.
  for (const [column, limit] of Object.entries(COUNT_LIMITS)) {
    const cell = cells.get(column);
    const count = exact(column);
    // Fail closed: a count in any other form ("3.0", "1,234", "null") can't be checked against the
    // limit, so it's hidden rather than let through if the export's formatting ever changes.
    if (cell !== undefined && cell !== NOT_APPLICABLE && count === null) cells.set(column, SUPPRESSED);
    else if (count && count < limit) cells.set(column, `<${limit}`);
  }

  // 2–4, until a pass hides nothing new.
  let changed = true;
  while (changed) {
    changed = false;

    // 2. Counts whose bound is hidden.
    for (const [column, bound] of Object.entries(BOUNDED_BY)) {
      if (isHidden(bound)) changed = suppress(column) || changed;
    }

    // 3. Counts that give away a small complement. Only exact inputs can: a hidden one stops the
    //    complement being worked out, and step 4's single label keeps it from bounding it either.
    for (const { from, count, hides } of COMPLEMENTS) {
      const inputs = from.map(exact);
      if (inputs.some((input) => input === null)) continue;
      const complement = count(inputs as number[]);
      if (complement < 1 || complement >= MINIMUM_ALLOWED_PARTICIPANT_COUNT) continue;
      for (const column of hides) changed = suppress(column) || changed;
    }

    //    One label where "suppressed" would leave a single value: the count it's held under is
    //    shown, so this depends on nothing the reader can't see. Step 4 carries it to linked counts.
    for (const { column, under, limit } of ONE_LABEL_UNDER) {
      if (exact(under) === limit + 1 && isHidden(column)) cells.set(column, SUPPRESSED);
    }

    // 4. Linked counts: one hidden hides the rest, and one "suppressed" makes them all "suppressed".
    for (const group of LINKED_COUNTS) {
      if (!group.some(isHidden)) continue;
      for (const column of group) changed = suppress(column) || changed;
      if (!group.some((column) => cells.get(column) === SUPPRESSED)) continue;
      for (const column of group) if (isHidden(column)) cells.set(column, SUPPRESSED);
    }
  }

  // 5. Figures computed from a hidden count: a range if all that's hidden is a small matched AC,
  //    else "suppressed". Anything but "n/a" counts as a figure, whatever its form ("0.0720", "1.2e-7",
  //    "Inf"), so no format slips past.
  let oddsRatioRanges: Record<string, string | null> | undefined;
  const range = (column: string, alleles: number): string | null => {
    const decimals = AF_DECIMALS[column];
    if (decimals !== undefined) return `<${roundUp(MINIMUM_ALLOWED_PARTICIPANT_COUNT / alleles, decimals)}`;
    const cohortAc = exact(COHORT_WIDE.ac);
    const cohortAn = exact(COHORT_WIDE.an);
    // Missing, or hidden for being small: either way there's no public count to compute against.
    if (cohortAc === null || cohortAn === null) return null;
    // Every odds-ratio column shares the matched AN, so the 19 enrichments are worked out once.
    oddsRatioRanges ??= oddsRatioSpans(alleles, cohortAc, cohortAn);
    return oddsRatioRanges[column];
  };

  for (const [column, { ac, an, alsoFrom = [] }] of Object.entries(DERIVED_FROM)) {
    const cell = cells.get(column);
    if (cell === undefined || cell === NOT_APPLICABLE || ![ac, an, ...alsoFrom].some(isHidden)) continue;
    const alleles = exact(an);
    const bounded = cells.get(ac) === SMALL && alleles ? range(column, alleles) : null;
    cells.set(column, bounded ?? SUPPRESSED);
  }

  return header.map((column) => cells.get(column)!);
}

/**
 * The odds ratio and its interval's ends, each as the "[low, high]" range it takes over every
 * matched AC of 1 to 19 the other counts allow. Null for a column no AC in that range gives a value.
 */
function oddsRatioSpans(matchedAn: number, cohortAc: number, cohortAn: number): Record<string, string | null> {
  const enrichments: Enrichment[] = [];
  for (let ac = 1; ac < MINIMUM_ALLOWED_PARTICIPANT_COUNT; ac++) {
    const enrichment = computeEnrichment(ac, matchedAn, cohortAc, cohortAn);
    if (enrichment) enrichments.push(enrichment);
  }
  return Object.fromEntries(
    Object.entries(ODDS_RATIO_FIGURES).map(([column, figure]) => {
      const values = enrichments.map(figure).filter((value) => value !== undefined);
      if (values.length === 0) return [column, null];
      return [column, `[${roundOut(Math.min(...values), "down")}, ${roundOut(Math.max(...values), "up")}]`];
    }),
  );
}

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
