export type SubpopCode = "EUR" | "AFR" | "AMR" | "EAS" | "SAS" | "MID" | "OTH";

export type GnomadSubpopCode = "AFR" | "AMR" | "EAS" | "FIN" | "NFE" | "ASJ" | "OTH" | "SAS";

export type ClinVarSignificance = "Pathogenic" | "Likely pathogenic" | "VUS" | "Likely benign" | "Benign";

export interface PopulationFrequency {
  population: SubpopCode | GnomadSubpopCode;
  af: number | null;
  ac: number | null;
  an: number | null;
}

interface CohortVariantBase {
  variant: string;
}

export interface AnnotatedCohortVariant extends CohortVariantBase {
  annotated: true;
  gene: string;
  consequence: string;
  proteinChange: string;
  /** null for all AoU fields below = this variant was not observed in All of Us. */
  aouSubpopulation: SubpopCode | null;
  aouAf: number | null;
  aouAc: number | null;
  aouAn: number | null;
  aouPopulations: PopulationFrequency[];
  aouAllAf: number | null;
  aouAllAc: number | null;
  aouAllAn: number | null;
  /** null for all gnomAD fields below = this variant was not observed in gnomAD. */
  gnomadSubpopulation: GnomadSubpopCode | null;
  gnomadAf: number | null;
  gnomadAc: number | null;
  gnomadAn: number | null;
  gnomadPopulations: PopulationFrequency[];
  gnomadAllAf: number | null;
  gnomadAllAc: number | null;
  gnomadAllAn: number | null;
  /** null = this variant has no ClinVar record. */
  clinvarSignificance: ClinVarSignificance | null;
  clinvarStars: number | null;
  clinvarHasConflicts: boolean;
  clinvarConditions: string[];
  /** When the ClinVar record was last updated -- not necessarily when it was last evaluated. */
  clinvarLastUpdated: string | null;
  spliceAi: number;
  /** LOFTEE's call. null = LOFTEE does not score this consequence type. */
  plof: "HC" | "LC" | null;
  /** LOFTEE's filter codes (why a call is LC); empty when plof is null. */
  plofFilters: string[];
  /** LOFTEE's flag codes (caveats on the call); empty when plof is null. */
  plofFlags: string[];
}

/** Nothing is known about this variant — it is in no annotation or frequency source. */
export interface UnannotatedCohortVariant extends CohortVariantBase {
  annotated: false;
}

export type CohortVariantRow = AnnotatedCohortVariant | UnannotatedCohortVariant;

/** Why phenotype-matched cohorts can't be computed for a variant at all: its chromosome. */
export type UnsupportedReason = "CHR_X" | "CHR_Y";

/** One ancestry group's allele counts among the matched participants who have genotype data. */
export interface AncestryAlleleStats {
  /** EUR, AFR, ...; or "Unknown" for participants whose prediction is blank. */
  ancestry: string;
  ac: number;
  an: number;
  af: number;
  homozygotes: number;
  heterozygotes: number;
}

interface FilteredVariantBase {
  variant: string;
  /** null = nothing is known about this variant; it is in no annotation source. */
  gene: string | null;
  /** Some variants have consequence annotation even when cohort-filtered stats don't exist yet. */
  consequence: string | null;
  /**
   * Set when phenotype-matched cohorts can't be computed for this variant at all, rather than its
   * stats merely being unavailable. Only ever on a row without stats.
   */
  unsupportedReason: UnsupportedReason | null;
}

export interface FilteredVariantWithStats extends FilteredVariantBase {
  hasStats: true;
  cohortAc: number;
  cohortAn: number;
  cohortAf: number;
  homozygotes: number;
  heterozygotes: number;
  /** null = not computed: it needs genotypes at other variants in the same gene. */
  clinvarPlpInTrans: number | null;
  afRatio: number;
  /** The same counts per ancestry group; the totals above are these summed. */
  ancestryStats: AncestryAlleleStats[];
}

export interface FilteredVariantWithoutStats extends FilteredVariantBase {
  hasStats: false;
}

export type FilteredVariantRow = FilteredVariantWithStats | FilteredVariantWithoutStats;

export interface BreakdownSegment {
  label: string;
  count: number;
  percent: number;
  color: string;
}

export interface SearchSummary {
  variantsRaw: string;
  variantsEnteredCount: number;
  variantsLimit: number;
}
