// The sentences closing each evidence tile in Review: what the result means, in words a
// non-statistician would use. One short sentence each; the tooltips keep the precise definitions.

import type { FilteredVariantWithStats } from "../types/results";
import { formatInt, formatRatio } from "./format";
import { SIMILARITY_FOLD, type Enrichment } from "./statistics";

// The usual bar for "unlikely to be chance", matching the 95% interval behind the verdict.
const SIGNIFICANCE = 0.05;

// How far observed and expected can differ before the plain reading stops saying "about as many".
const NOTABLE_FOLD = 1.5;

export function pValueMeaning(pValue: number, tests: number): string {
  if (Math.min(1, pValue * tests) < SIGNIFICANCE) {
    return tests > 1
      ? `This difference is probably not a coincidence, even allowing for the ${formatInt(tests)} variants searched.`
      : "This difference is probably not a coincidence.";
  }
  if (pValue < SIGNIFICANCE) {
    return `This difference looks real on its own, but with ${formatInt(tests)} variants searched, one like it can turn up by chance.`;
  }
  return "A difference this size could easily be a coincidence.";
}

export function oddsRatioMeaning(enrichment: Enrichment): string {
  const { ci, matchedAc } = enrichment;
  if (!ci) {
    return matchedAc === 0
      ? "No one in the cohort carries this variant, so there's nothing to compare."
      : "Everyone in the cohort carries this variant, so there's nothing to compare.";
  }
  if (ci[0] > 1) return "This allele is more common in this group than in the rest of the cohort.";
  if (ci[1] < 1) return "This allele is less common in this group than in the rest of the cohort.";
  if (ci[0] >= 1 / SIMILARITY_FOLD && ci[1] <= SIMILARITY_FOLD) {
    return "This allele is about as common in this group as in the rest of the cohort.";
  }
  return "There isn't enough data yet to say whether this allele is more or less common here.";
}

export function observedMeaning({ matchedAc: observed, expectedMatchedAc: expected }: Enrichment): string {
  if (observed === 0) {
    if (expected === 0) return "No one in the cohort carries this variant, so none were expected.";
    return expected < 1
      ? "No copies were seen, but fewer than one was expected, so that's no surprise."
      : "No copies were seen, though a group this size would usually have some.";
  }
  const fold = expected > 0 ? observed / expected : Infinity;
  if (fold >= NOTABLE_FOLD) {
    return Number.isFinite(fold)
      ? `This group has about ${formatRatio(fold)} the copies you'd expect for its size.`
      : "Copies turned up where none would be expected.";
  }
  if (fold <= 1 / NOTABLE_FOLD) return "This group has fewer copies than you'd expect for its size.";
  return "This group has about the number of copies you'd expect for its size.";
}

/** `condition` is the filter's conditions as alternatives, "A or B". */
export function carriersMeaning(
  { homozygotes, heterozygotes }: FilteredVariantWithStats,
  participantCount: number,
  condition: string,
): string {
  const carriers = homozygotes + heterozygotes;
  const were =
    carriers === 0 ? "none were carriers" : carriers === 1 ? "1 was a carrier" : `${formatInt(carriers)} were carriers`;
  return `Of ${formatInt(participantCount)} people with ${condition}, ${were} of this allele.`;
}
