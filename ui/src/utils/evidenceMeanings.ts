// The words on each evidence tile in Review, apart from its label and figures: the sentence closing
// it, saying what the result means in words a non-statistician would use, and the tooltip beside
// its label, for what the tile shows that the sentence doesn't explain.

import type { FilteredVariantWithStats } from "../types/results";
import { formatExpected, formatInt, formatRatio } from "./format";
import { SIMILARITY_FOLD, type Enrichment } from "./statistics";

// The usual bar for "unlikely to be chance", matching the 95% interval behind the verdict.
const SIGNIFICANCE = 0.05;

// How far observed and expected can differ before the plain reading stops saying "about as many".
const NOTABLE_FOLD = 1.5;

/** The tooltip beside each tile's label. */
export const EVIDENCE_TOOLTIPS = {
  pValue:
    "How likely a difference at least this large would be if the condition had nothing to do with this allele. Smaller is stronger evidence. " +
    "The figure underneath corrects for the number of variants searched (Bonferroni).",
  oddsRatio:
    "The odds of carrying this allele in this group, divided by the odds in the rest of the cohort. Above 1 means more common in this group. " +
    "The 95% interval underneath is what decides the verdict.",
  carriers:
    "P/LP in trans: heterozygotes who also carry a ClinVar pathogenic or likely pathogenic variant on the other copy of the gene. " +
    "For a recessive condition, they and the homozygotes are the carriers whose genotype could explain their condition.",
  observed:
    "Copies of this allele observed in this group, against how many the cohort-wide frequency predicts for its size. " +
    "Where shown, the figure underneath adjusts that prediction for the group's ancestry mix; if it is much closer to the observed count, ancestry may account for part of the difference.",
} as const;

export function pValueMeaning(pValue: number, tests: number): string {
  if (Math.min(1, pValue * tests) < SIGNIFICANCE) {
    return tests > 1
      ? `This difference is unlikely to be due to chance, even after correcting for the ${formatInt(tests)} variants searched.`
      : "This difference is unlikely to be due to chance.";
  }
  if (pValue < SIGNIFICANCE) {
    return `This difference is significant on its own, but not after correcting for the ${formatInt(tests)} variants searched.`;
  }
  return "A difference of this size is consistent with chance.";
}

export function oddsRatioMeaning(enrichment: Enrichment): string {
  const { ci, matchedAc } = enrichment;
  if (!ci) {
    return matchedAc === 0
      ? "No one in the cohort carries this allele, so no comparison is possible."
      : "Everyone in the cohort carries this allele, so no comparison is possible.";
  }
  if (ci[0] > 1) return "This allele is more common in this group than in the rest of the cohort.";
  if (ci[1] < 1) return "This allele is less common in this group than in the rest of the cohort.";
  if (ci[0] >= 1 / SIMILARITY_FOLD && ci[1] <= SIMILARITY_FOLD) {
    return "This allele is about as common in this group as in the rest of the cohort.";
  }
  return "The data are insufficient to say whether this allele is more or less common in this group.";
}

export function observedMeaning({ matchedAc: observed, expectedMatchedAc: expected }: Enrichment): string {
  if (observed === 0) {
    if (expected === 0) return "No one in the cohort carries this allele, so none were expected.";
    return expected < 1
      ? "No copies were observed, consistent with the fewer than one expected for a group of this size."
      : `No copies were observed, although about ${formatExpected(expected)} were expected for a group of this size.`;
  }
  const fold = expected > 0 ? observed / expected : Infinity;
  if (fold >= NOTABLE_FOLD) {
    return Number.isFinite(fold)
      ? `This group carries about ${formatRatio(fold)} the expected number of copies for its size.`
      : // Only when the cohort-wide frequency is zero, which the group's own copies contradict.
        "Copies were observed although the cohort-wide frequency predicts none, so the two sources disagree.";
  }
  if (fold <= 1 / NOTABLE_FOLD) return "This group carries fewer copies than expected for its size.";
  return "This group carries about the expected number of copies for its size.";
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
