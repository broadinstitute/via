// The All of Us Data and Statistics Dissemination Policy (2020-04-27): "No participant count of 1
// to 20 can be published or distributed directly (a count of 0 is permitted)", and "No data or
// statistics can be reported that allow a participant count of 1 to 20 to be derived from other
// reported cells or information ... This includes the use of percentages or other mathematical
// formulas". The TSV export leaves the workspace, so its rows go through maskSmallCounts first.
// What matters is what a reader could work out from the file and public information. We've since
// been told a count of exactly 20 may be reported, so "small" below means 1 to 19; zero is allowed.
//
// The All of Us figures in a row fall into two blocks: the phenotype-matched participants, and the
// max subpopulation. Each block is shown in one of three ways, never a mix:
//
// - Exact, when none of its anchor counts is small. The anchors (MATCHED_ANCHORS,
//   SUBPOP_ANCHORS) are every participant or allele count a reader could work out from the block
//   and the public cohort-wide counts: the cells of the genotype table, inside the group and out.
//   A count missing from that list is the only way an exact block can leak, so it's kept short
//   and checked whole rather than rule by rule.
// - Small AC, when the block's AC is 1 to 19 and its AN is shown. The AC reads "<20", as do the
//   genotype counts that make it up, and the AN stays exact, so the AF is given as "<" 20 / AN and
//   the odds ratio as the range AC = 1 to 19 spans. Before that's allowed, readerCanPin plays the
//   reader: it tries every AC and genotype count the shown cells and public counts allow, and if
//   any anchor comes out the same in all of them, and small, the block is suppressed instead.
//   That catches the edges, where a public count leaves "<20" only one possible value. For the
//   max subpopulation that includes being the max: its AF is at least the cohort-wide AF.
// - Suppressed, for everything else: every cell in the block reads "suppressed", zeros and "n/a"
//   included, so the only thing it tells a reader is that some anchor is small. (An AF of "n/a"
//   would say the AN is 0.) Computed figures in a small-AC block are overwritten the same way.
//
// The cohort-wide counts (COHORT_WIDE) aren't in the file but are public when they're 20 or more
// (40 for the AN), so the caller passes them in and the outside-the-group anchors use them. Each
// is public on its own: a cohort-wide AC of 5 is hidden, but the AN beside it isn't, and the
// participants called outside the group need only the AN. A hidden one can't be worked against,
// and the odds ratio, which is computed from both and would give a hidden one back, is suppressed.
//
// The two blocks describe groups whose overlap the file never gives, so they constrain each other
// only through the cohort's genotype split: how many carriers are homozygous and how many not.
// That can turn a subpopulation's AC into a count of its carriers: with no heterozygotes anywhere,
// an exact AC of 20 is exactly 10 people, and "<20" can only be even. An exact matched block gives
// the split inside the group. Outside it, with A alternate and R reference alleles left over from
// the public cohort-wide counts, the heterozygotes can number anything from 0 to the smaller of A
// and R, unless one of them is 0: no alternate alleles (no carriers outside) or no reference
// alleles (everyone outside homozygous). A or R of 1 to 19 is an anchor, which hides the matched
// block. So in those two cases only, the cohort's whole split is known, and the max subpopulation
// isn't shown at all, exact or not. (On chrX, men outside add more ways to split, not fewer.)
//
// Only All of Us figures are masked; gnomAD's are public and stay exact.

import { computeEnrichment, type Enrichment } from "../statistics";

/** The smallest participant count that may be reported exactly; 1 up to this is hidden (0 is allowed). */
export const MINIMUM_ALLOWED_PARTICIPANT_COUNT = 20;
/** Every participant contributes two alleles, so an allele number under 40 is 19 or fewer people. */
export const ALLELE_NUMBER_LIMIT = 2 * MINIMUM_ALLOWED_PARTICIPANT_COUNT;
export const SUPPRESSED = "suppressed";

const LIMIT = MINIMUM_ALLOWED_PARTICIPANT_COUNT;
const SMALL = `<${LIMIT}`;
/** The export's placeholder for a figure that doesn't apply, which reveals nothing. */
const NOT_APPLICABLE = "n/a";

/**
 * Cohort-wide All of Us counts that aren't exported but are public when they're 20 or more. Pass
 * them as `known` to maskSmallCounts; they're never written out.
 */
export const COHORT_WIDE = { ac: "aou_all_ac", an: "aou_all_an" } as const;

const MATCHED = {
  ac: "filtered_ac",
  an: "filtered_an",
  af: "filtered_af",
  hom: "n_homalt",
  het: "n_het",
  inTrans: "clinvar_plp_in_trans",
} as const;
const ODDS_RATIO = ["odds_ratio", "odds_ratio_ci_low", "odds_ratio_ci_high"] as const;
const SUBPOP = { ac: "aou_max_subpop_ac", an: "aou_max_subpop_an", af: "aou_max_subpop_af" } as const;

/** Every exported column the masker reads or rewrites; the export's tests check each is there. */
export const MASKED_COLUMNS: readonly string[] = [...Object.values(MATCHED), ...ODDS_RATIO, ...Object.values(SUBPOP)];

/**
 * The cohort-wide counts, each null unless it's public. They're public independently: a cohort-wide
 * AC of 5 is hidden, but the AN beside it is still public, and checks that need only the AN use it.
 */
interface Cohort {
  ac: number | null;
  an: number | null;
}

/** Both cohort-wide counts, when both are public: what the odds ratio needs. */
const bothPublic = (cohort: Cohort) => (cohort.ac !== null && cohort.an !== null ? { ac: cohort.ac, an: cohort.an } : null);

interface MatchedCounts {
  ac: number;
  an: number;
  hom: number;
  het: number;
  /** Null when the export has no in-trans figure. */
  inTrans: number | null;
}

interface SubpopCounts {
  ac: number;
  an: number;
}

/** A count a reader could work out, and the smallest value it may take other than zero. */
interface Anchor<T> {
  name: string;
  limit: number;
  /** Null when it can't be worked out, e.g. without public cohort-wide counts. */
  count: (counts: T, cohort: Cohort) => number | null;
}

/** Outside the group: what's left of the cohort-wide counts once the group's are taken away. */
function outsideAnchors<T extends { ac: number; an: number }>(group: string): Anchor<T>[] {
  return [
    {
      name: `alternate alleles outside the ${group}`,
      limit: LIMIT,
      count: (c, cohort) => (cohort.ac === null ? null : cohort.ac - c.ac),
    },
    {
      // Few of them means few participants there without two copies (1 is one heterozygote).
      name: `reference alleles outside the ${group}`,
      limit: LIMIT,
      count: (c, cohort) => (cohort.ac === null || cohort.an === null ? null : cohort.an - c.an - (cohort.ac - c.ac)),
    },
    {
      // Half the alleles, rounded up so one allele (a man on chrX) counts as a person.
      name: `participants called outside the ${group}`,
      limit: LIMIT,
      count: (c, cohort) => (cohort.an === null ? null : Math.ceil((cohort.an - c.an) / 2)),
    },
  ];
}

const MATCHED_ANCHORS: readonly Anchor<MatchedCounts>[] = [
  { name: "matched alternate alleles", limit: LIMIT, count: (c) => c.ac },
  { name: "matched allele number", limit: ALLELE_NUMBER_LIMIT, count: (c) => c.an },
  { name: "homozygotes", limit: LIMIT, count: (c) => c.hom },
  { name: "heterozygotes", limit: LIMIT, count: (c) => c.het },
  // The alleles left once the carriers' are counted belong to participants without the variant,
  // one allele each for men on chrX, two otherwise: at least half as many people, rounded up. An
  // odd leftover is still a person: AN 81 beside 40 carriers leaves 1 allele, exactly one man.
  { name: "called participants without the variant", limit: LIMIT, count: (c) => Math.ceil(c.an / 2 - c.hom - c.het) },
  { name: "heterozygotes with a P/LP variant in trans", limit: LIMIT, count: (c) => c.inTrans },
  { name: "heterozygotes without one", limit: LIMIT, count: (c) => (c.inTrans === null ? null : c.het - c.inTrans) },
  ...outsideAnchors<MatchedCounts>("matched group"),
];

const SUBPOP_ANCHORS: readonly Anchor<SubpopCounts>[] = [
  { name: "subpopulation alternate alleles", limit: LIMIT, count: (c) => c.ac },
  { name: "subpopulation allele number", limit: ALLELE_NUMBER_LIMIT, count: (c) => c.an },
  // Carried by between half that many participants and that many.
  { name: "subpopulation reference alleles", limit: LIMIT, count: (c) => c.an - c.ac },
  ...outsideAnchors<SubpopCounts>("max subpopulation"),
];

const isSmall = (count: number | null, limit: number) => count !== null && count >= 1 && count < limit;

function anySmall<T>(anchors: readonly Anchor<T>[], counts: T, cohort: Cohort): boolean {
  return anchors.some(({ count, limit }) => isSmall(count(counts, cohort), limit));
}

/**
 * Whether a reader could work out a small anchor exactly from a small-AC block: true if, across
 * every set of counts the shown cells and the public counts allow, some anchor takes one value, and
 * it's small. The candidates can be a little narrower than a real reader's (the AN / 2 limit on
 * participants errs on chrX), which only makes this suppress more; with none left, it suppresses.
 */
function readerCanPin<T>(candidates: readonly T[], anchors: readonly Anchor<T>[], cohort: Cohort): boolean {
  if (candidates.length === 0) return true;
  return anchors.some(({ count, limit }) => {
    const values = new Set(candidates.map((candidate) => count(candidate, cohort)));
    const [value] = values;
    return values.size === 1 && isSmall(value, limit);
  });
}

/** The counts a "0" or "<20" label allows. */
const allowed = (count: number) => (count === 0 ? [0] : Array.from({ length: LIMIT - 1 }, (_, i) => i + 1));

/** Whether an AC of `ac` fits the public cohort-wide counts, given the group's AN; each limit needs its counts. */
const fitsCohort = (ac: number, an: number, cohort: Cohort) =>
  (cohort.ac === null || ac <= cohort.ac) && (cohort.ac === null || cohort.an === null || cohort.ac - ac <= cohort.an - an);

/** Every matched AC, homozygote, heterozygote and in-trans count a small-AC block's cells allow. */
function matchedCandidates(shown: MatchedCounts, cohort: Cohort): MatchedCounts[] {
  const candidates: MatchedCounts[] = [];
  for (let ac = 1; ac < LIMIT; ac++) {
    if (ac > shown.an || !fitsCohort(ac, shown.an, cohort)) continue;
    for (const het of allowed(shown.het)) {
      const hom = (ac - het) / 2;
      if (!Number.isInteger(hom) || hom < 0 || !allowed(shown.hom).includes(hom) || hom + het > shown.an / 2) continue;
      const inTransCounts = shown.inTrans === null ? [null] : allowed(shown.inTrans).filter((n) => n <= het);
      for (const inTrans of inTransCounts) candidates.push({ ac, an: shown.an, hom, het, inTrans });
    }
  }
  return candidates;
}

/**
 * Every subpopulation AC a small-AC block's cells allow. It's the population with the highest AF,
 * and the cohort-wide AF is an average over the populations, so its AF is at least the cohort-wide
 * one: with cohort-wide 100 / 1000 and an AN of 190, the AC is at least 19, and "<20" is only 19.
 */
function subpopCandidates(shown: SubpopCounts, cohort: Cohort): SubpopCounts[] {
  const candidates: SubpopCounts[] = [];
  for (let ac = 1; ac < LIMIT; ac++) {
    // AC / AN ≥ cohort AC / cohort AN, multiplied out to stay in whole numbers.
    const atLeastCohortAf = cohort.ac === null || cohort.an === null || ac * cohort.an >= cohort.ac * shown.an;
    if (ac <= shown.an && fitsCohort(ac, shown.an, cohort) && atLeastCohortAf) candidates.push({ ac, an: shown.an });
  }
  return candidates;
}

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
  const cells = new Map(header.map((column, index) => [column, values[index]] as const));
  const count = (cell: string | undefined) => (cell !== undefined && /^\d+$/.test(cell) ? Number(cell) : null);
  const missing = (cell: string | undefined) => cell === undefined || cell === NOT_APPLICABLE;

  const cohortAc = count(known[COHORT_WIDE.ac]);
  const cohortAn = count(known[COHORT_WIDE.an]);
  const cohort: Cohort = {
    ac: cohortAc !== null && (cohortAc === 0 || cohortAc >= LIMIT) ? cohortAc : null,
    an: cohortAn !== null && cohortAn >= ALLELE_NUMBER_LIMIT ? cohortAn : null,
  };

  /**
   * Writes `text` over `columns`. "n/a" stays only where `keepNotApplicable` says so: in a block
   * that isn't exact, "n/a" where a figure would be can say why it isn't there.
   */
  const write = (columns: readonly string[], text: string, keepNotApplicable = false) => {
    for (const column of columns) {
      const cell = cells.get(column);
      if (cell !== undefined && !(keepNotApplicable && cell === NOT_APPLICABLE)) cells.set(column, text);
    }
  };
  /**
   * A block's counts: "absent" when they're all "n/a" (nothing to mask), and null when any is
   * anything else but a whole number. That's failing closed: a count in another form ("3.0",
   * "1,234", "null") can't be checked, so its block is suppressed rather than let through if the
   * export's formatting ever changes. Optional columns may be "n/a" on their own.
   */
  const read = (columns: Record<string, string>, optional: readonly string[] = []) => {
    const entries = Object.entries(columns).map(([key, column]) => [key, cells.get(column)] as const);
    if (entries.every(([, cell]) => missing(cell))) return "absent";
    const counts: Record<string, number | null> = {};
    for (const [key, cell] of entries) {
      if (optional.includes(key) && missing(cell)) counts[key] = null;
      else if ((counts[key] = count(cell)) === null) return null;
    }
    return counts;
  };

  // The matched block.
  const matchedColumns = [...Object.values(MATCHED), ...ODDS_RATIO];
  const { ac, an, hom, het, inTrans } = MATCHED;
  const matched = read({ ac, an, hom, het, inTrans }, ["inTrans"]) as MatchedCounts | "absent" | null;
  /** Whether the shown counts give the whole cohort's genotype split (see the header). */
  let matchedGivesCohortSplit = false;
  if (matched === null) {
    write(matchedColumns, SUPPRESSED);
  } else if (matched !== "absent") {
    if (!anySmall(MATCHED_ANCHORS, matched, cohort)) {
      // Exact, but the odds ratio is computed from the cohort-wide counts: without public ones, it
      // would give a hidden one back.
      if (!bothPublic(cohort)) write(ODDS_RATIO, SUPPRESSED);
      // No alternate alleles outside the group, or (with both counts public) no reference alleles.
      const noAlternateOutside = cohort.ac !== null && cohort.ac === matched.ac;
      const noReferenceOutside = cohort.ac !== null && cohort.an !== null && cohort.an - matched.an === cohort.ac - matched.ac;
      matchedGivesCohortSplit = noAlternateOutside || noReferenceOutside;
    } else if (
      isSmall(matched.ac, LIMIT) &&
      matched.an >= ALLELE_NUMBER_LIMIT &&
      !readerCanPin(matchedCandidates(matched, cohort), MATCHED_ANCHORS, cohort)
    ) {
      // Zeros stay, and so does an in-trans count the export doesn't have.
      for (const column of [MATCHED.ac, MATCHED.hom, MATCHED.het, MATCHED.inTrans]) {
        if (count(cells.get(column)) !== 0) write([column], SMALL, true);
      }
      write([MATCHED.af], `<${roundUp(LIMIT / matched.an, 4)}`);
      const both = bothPublic(cohort);
      const ranges = both ? oddsRatioRanges(matched.an, both) : null;
      for (const column of ODDS_RATIO) write([column], ranges?.[column] ?? SUPPRESSED);
    } else {
      write(matchedColumns, SUPPRESSED);
    }
  }

  // The max-subpopulation block.
  const subpopColumns = Object.values(SUBPOP);
  const subpop = read({ ac: SUBPOP.ac, an: SUBPOP.an }) as SubpopCounts | "absent" | null;
  if (subpop === null || (subpop !== "absent" && matchedGivesCohortSplit)) {
    // Unreadable, or the matched block gives the cohort's genotype split (see the header).
    write(subpopColumns, SUPPRESSED);
  } else if (subpop !== "absent" && anySmall(SUBPOP_ANCHORS, subpop, cohort)) {
    if (
      isSmall(subpop.ac, LIMIT) &&
      subpop.an >= ALLELE_NUMBER_LIMIT &&
      !readerCanPin(subpopCandidates(subpop, cohort), SUBPOP_ANCHORS, cohort)
    ) {
      write([SUBPOP.ac], SMALL);
      write([SUBPOP.af], `<${roundUp(LIMIT / subpop.an, 6)}`);
    } else {
      write(subpopColumns, SUPPRESSED);
    }
  }

  return header.map((column) => cells.get(column)!);
}

/** How each odds-ratio column reads its figure from an enrichment; undefined when there's none. */
const ODDS_RATIO_FIGURES: Readonly<Record<string, (enrichment: Enrichment) => number | undefined>> = {
  odds_ratio: (enrichment) => enrichment.oddsRatio,
  odds_ratio_ci_low: (enrichment) => enrichment.ci?.[0],
  odds_ratio_ci_high: (enrichment) => enrichment.ci?.[1],
};

/**
 * The odds ratio and its interval's ends, each as the "[low, high]" range it takes over every
 * matched AC of 1 to 19 the other counts allow. Null for a column no AC in that range gives a value.
 */
function oddsRatioRanges(matchedAn: number, cohort: { ac: number; an: number }): Record<string, string | null> {
  const enrichments: Enrichment[] = [];
  for (let ac = 1; ac < LIMIT; ac++) {
    const enrichment = computeEnrichment(ac, matchedAn, cohort.ac, cohort.an);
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
