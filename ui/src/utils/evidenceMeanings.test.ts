import { describe, expect, it } from "vitest";
import type { FilteredVariantWithStats } from "../types/results";
import { carriersMeaning, observedMeaning, oddsRatioMeaning, pValueMeaning } from "./evidenceMeanings";
import type { Enrichment } from "./statistics";

/** An enrichment with only the fields a meaning reads set; the rest don't matter here. */
const enrichment = (fields: Partial<Enrichment>) => ({ matchedAc: 5, expectedMatchedAc: 5, ci: [0.5, 2], ...fields }) as Enrichment;

describe("pValueMeaning", () => {
  it("says unlikely to be chance when it clears 0.05 after correcting for every test", () => {
    expect(pValueMeaning(0.001, 10)).toBe("This difference is unlikely to be due to chance, even after correcting for the 10 variants searched.");
    expect(pValueMeaning(0.01, 1)).toBe("This difference is unlikely to be due to chance.");
  });

  it("says it could be chance when only the uncorrected p-value clears 0.05", () => {
    expect(pValueMeaning(0.01, 10)).toBe("This difference is significant on its own, but not after correcting for the 10 variants searched.");
  });

  it("says it could easily be chance otherwise", () => {
    expect(pValueMeaning(0.05, 1)).toBe("A difference of this size is consistent with chance.");
  });
});

describe("oddsRatioMeaning", () => {
  it("reads the interval: above 1, below 1, within the similarity fold, or neither", () => {
    expect(oddsRatioMeaning(enrichment({ ci: [1.2, 4] }))).toBe("This allele is more common in this group than in the rest of the cohort.");
    expect(oddsRatioMeaning(enrichment({ ci: [0.1, 0.8] }))).toBe("This allele is less common in this group than in the rest of the cohort.");
    expect(oddsRatioMeaning(enrichment({ ci: [0.6, 1.5] }))).toBe("This allele is about as common in this group as in the rest of the cohort.");
    expect(oddsRatioMeaning(enrichment({ ci: [0.2, 5] }))).toBe("The data are insufficient to say whether this allele is more or less common in this group.");
  });

  it("says there's nothing to compare without an interval", () => {
    expect(oddsRatioMeaning(enrichment({ ci: null, matchedAc: 0 }))).toBe("No one in the cohort carries this allele, so no comparison is possible.");
    expect(oddsRatioMeaning(enrichment({ ci: null, matchedAc: 8 }))).toBe("Everyone in the cohort carries this allele, so no comparison is possible.");
  });
});

describe("observedMeaning", () => {
  const observed = (matchedAc: number, expectedMatchedAc: number) => observedMeaning(enrichment({ matchedAc, expectedMatchedAc }));

  it("reads none seen by how many were expected", () => {
    expect(observed(0, 0)).toBe("No one in the cohort carries this allele, so none were expected.");
    expect(observed(0, 0.4)).toBe("No copies were observed, consistent with the fewer than one expected for a group of this size.");
    expect(observed(0, 3)).toBe("No copies were observed, although about 3.0 were expected for a group of this size.");
  });

  it("gives the fold when it's at least 1.5 either way", () => {
    expect(observed(6, 2)).toBe("This group carries about 3× the expected number of copies for its size.");
    expect(observed(3, 0)).toBe("Copies were observed although the cohort-wide frequency predicts none, so the two sources disagree.");
    expect(observed(2, 6)).toBe("This group carries fewer copies than expected for its size.");
    expect(observed(5, 4)).toBe("This group carries about the expected number of copies for its size.");
  });
});

describe("carriersMeaning", () => {
  const carriers = (homozygotes: number, heterozygotes: number) =>
    carriersMeaning({ homozygotes, heterozygotes } as FilteredVariantWithStats, 1200, "asthma or COPD");

  it("counts homozygous and heterozygous carriers together", () => {
    expect(carriers(0, 0)).toBe("Of 1,200 people with asthma or COPD, none were carriers of this allele.");
    expect(carriers(0, 1)).toBe("Of 1,200 people with asthma or COPD, 1 was a carrier of this allele.");
    expect(carriers(2, 1)).toBe("Of 1,200 people with asthma or COPD, 3 were carriers of this allele.");
  });
});
