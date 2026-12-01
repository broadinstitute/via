// LOFTEE's filter and flag codes, for the pLOF tooltip. A filter is why LOFTEE downgraded a call
// to low confidence; a flag is a caveat that leaves the call as it is. The descriptions are the
// LOFTEE README's own (github.com/konradjk/loftee, grch38 branch), with Markdown removed. Two
// codes needed help: RESCUE_ACCEPTOR is "Ditto" there, so it repeats RESCUE_DONOR for acceptors,
// and NO_EXON_NUMBER is emitted by LoF.pm but described only in the README's overview. Codes not
// listed here are shown as the raw code.

export type PlofCall = "HC" | "LC";

const FILTERS: Record<string, string> = {
  END_TRUNC: "The LoF variant falls in the last filter_position of the transcript (default = 0.05).",
  INCOMPLETE_CDS: "The LoF falls in a transcript whose start or stop codons are not known.",
  EXON_INTRON_UNDEF: "The LoF falls in a transcript whose exon/intron boundaries are undefined in the EnsEMBL API.",
  SMALL_INTRON: "The LoF falls in a splice site of a small (biologically unlikely; default < 15 bp) intron.",
  ANC_ALLELE: "The alternate allele of the LoF reverts the sequence back to the ancestral state.",
  NON_DONOR_DISRUPTING: "An essential splice donor variant's DISRUPTION_PROB fails to exceed the donor_disruption_cutoff.",
  NON_ACCEPTOR_DISRUPTING:
    "An essential splice acceptor variant's DISRUPTION_PROB fails to exceed the acceptor_disruption_cutoff.",
  RESCUE_DONOR:
    "A splice donor-disrupting variant (either essential or extended with sufficient DONOR_DISRUPTION_PROB) is " +
    "rescued by an alternative splice site (less than max_scan_distance bp away) with an MES score above " +
    "donor_rescue_cutoff. The variant in question, which was formerly determined to disrupt an existing splice " +
    "site, gets downgraded to an LC LoF.",
  RESCUE_ACCEPTOR:
    "A splice acceptor-disrupting variant (either essential or extended with sufficient ACCEPTOR_DISRUPTION_PROB) " +
    "is rescued by an alternative splice site (less than max_scan_distance bp away) with an MES score above " +
    "acceptor_rescue_cutoff. The variant in question, which was formerly determined to disrupt an existing splice " +
    "site, gets downgraded to an LC LoF.",
  GC_TO_GT_DONOR:
    "Essential donor splice variant creates a more canonical splice site (strengthening the site if anything, " +
    "thus unlikely to disrupt splicing).",
  "5UTR_SPLICE": "Essential splice variant LoF occurs in the UTR of the transcript.",
  "3UTR_SPLICE": "Essential splice variant LoF occurs in the UTR of the transcript.",
};

const FLAGS: Record<string, string> = {
  SINGLE_EXON: "The LoF falls in a single exon transcript.",
  NAGNAG_SITE: "The LoF is a splice variant that falls into a NAGNAG sequence, which may indicate a frame-restoring splice site.",
  PHYLOCSF_WEAK:
    "The LoF falls in an exon that does not exhibit a pattern of conservation typical of a protein-coding exon.",
  PHYLOCSF_UNLIKELY_ORF:
    "The LoF falls in an exon that exhibits a pattern of conservation typical of a protein-coding exon, but the " +
    "reading frame is likely offset.",
  NON_CAN_SPLICE: "The LoF is a splice variant that falls in a non-canonical splice site (not GT..AG).",
  NO_EXON_NUMBER: "Variants where no exon number is indicated (apparently because the variant overlaps an intron).",
};

const describe = (codes: string[], readings: Record<string, string>) =>
  codes.map((code) => `• ${readings[code] ?? code}`);

/** The call in words: "High-confidence loss of function". */
export function plofCallLabel(call: PlofCall): string {
  return `${call === "HC" ? "High" : "Low"}-confidence loss of function`;
}

/**
 * The pLOF tooltip: the call, then why it's low confidence and any caveats, one bullet per code,
 * as lines for the app's tooltip (which keeps line breaks).
 */
export function plofTooltip(call: PlofCall, filters: string[], flags: string[]): string {
  const sections = [`${plofCallLabel(call)} (LOFTEE)`];
  if (filters.length > 0) {
    sections.push(["Why low confidence:", ...describe(filters, FILTERS)].join("\n"));
  }
  if (flags.length > 0) {
    sections.push([flags.length === 1 ? "Caveat:" : "Caveats:", ...describe(flags, FLAGS)].join("\n"));
  }
  if (filters.length === 0 && flags.length === 0) {
    sections.push("No caveats flagged.");
  }
  return sections.join("\n\n");
}
