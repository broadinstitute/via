export type PlofCall = "HC" | "LC";

// The descriptions for these flags and filters are largely taken from the LOFTEE README, with some edits for clarity.
// Refer to the LOFTEE README in the official repo: https://github.com/konradjk/loftee

const FILTERS: Record<string, string> = {
  END_TRUNC: "The variant is near the end of the coding sequence, so the shortened protein may keep its function.",
  INCOMPLETE_CDS: "The transcript's coding sequence has an undefined start or end.",
  EXON_INTRON_UNDEF: "The exon and intron boundaries around the variant can't be determined.",
  SMALL_INTRON: "The variant is next to an unusually small intron, which may not be spliced normally.",
  ANC_ALLELE: "The alternate allele is the ancestral one, so the variant may restore the ancestral state.",
  NON_DONOR_DISRUPTING: "The variant is predicted not to disrupt the splice donor site.",
  NON_ACCEPTOR_DISRUPTING: "The variant is predicted not to disrupt the splice acceptor site.",
  RESCUE_DONOR: "A nearby donor site may rescue splicing.",
  RESCUE_ACCEPTOR: "A nearby acceptor site may rescue splicing.",
  NON_CAN_SPLICE: "The variant is at a non-canonical splice site (not GT..AG).",
  GC_TO_GT_DONOR: "The variant changes a GC donor to the canonical GT, which likely keeps splicing intact.",
  "5UTR_SPLICE": "The variant is at a splice site in the 5' UTR.",
  "3UTR_SPLICE": "The variant is at a splice site in the 3' UTR.",
};

const FLAGS: Record<string, string> = {
  SINGLE_EXON: "The variant is in a single-exon transcript.",
  NAGNAG_SITE: "The variant is at a splice site in a NAGNAG sequence, which may indicate a frame-restoring splice site.",
  PHYLOCSF_WEAK: "The exon is weakly conserved across species.",
  PHYLOCSF_UNLIKELY_ORF: "The exon is conserved like a protein-coding exon, but the reading frame is likely offset.",
  NO_EXON_NUMBER: "The variant has no exon number, apparently because it overlaps an intron.",
  PHYLOCSF_TOO_SHORT: "The exon is too short to judge its conservation.",
  NON_CAN_SPLICE_SURR: "The exon is flanked by non-canonical splice sites.",
};

// A code is looked up on its own side first, then the other: some codes changed sides between
// LOFTEE versions (i.e. NON_CAN_SPLICE was a filter until late 2018, a flag since).
const describe = (codes: string[], readings: Record<string, string>) =>
  codes.map((code) => `• ${readings[code] ?? FILTERS[code] ?? FLAGS[code] ?? code}`);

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
