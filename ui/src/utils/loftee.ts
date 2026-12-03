// LOFTEE's filter and flag codes, for the pLOF tooltip. A filter is why LOFTEE downgraded a call
// to low confidence; a flag is a caveat that leaves the call as it is. Codes not listed here are
// shown as the raw code.
//
// Where each description comes from, marked on every entry:
// - [README]   Verbatim from the "Possible values" lists in the LOFTEE README
//              (github.com/konradjk/loftee, grch38 branch), with Markdown removed.
// - [ADAPTED]  Built from README text, but not a quote. Says what was changed.
// - [OVERVIEW] Not in the README's code lists; taken from its prose overview of filters and flags.
// - [OLD README] Described in an earlier README revision, but no longer emitted as a filter or flag
//              by current LOFTEE. Kept because we don't know which version annotated the VAT.
// - TODO(docs) Commented-out placeholder: a code we may see that LOFTEE never documented. Until it's
//              filled in and uncommented, the tooltip shows the raw code.
//
// Checked against LoF.pm on the grch38 branch: every code current LOFTEE can emit is listed. The
// VAT's LOFTEE version isn't recorded (docs/vat_table_design_doc.txt doesn't say), so older codes
// could turn up in real data too.

export type PlofCall = "HC" | "LC";

const FILTERS: Record<string, string> = {
  END_TRUNC: "Near the end of the coding sequence, so the shortened protein may keep its function.",
  INCOMPLETE_CDS: "The transcript's coding sequence has an undefined start or end.",
  EXON_INTRON_UNDEF: "The exon and intron boundaries around the variant can't be determined.",
  SMALL_INTRON: "Next to an unusually small intron, which may not be spliced normally.",
  ANC_ALLELE: "The alternate allele is the ancestral one, so the variant may restore the ancestral state.",
  NON_DONOR_DISRUPTING: "Predicted not to disrupt the splice donor site.",
  NON_ACCEPTOR_DISRUPTING: "Predicted not to disrupt the splice acceptor site.",
  RESCUE_DONOR: "A nearby donor site may rescue splicing.",
  RESCUE_ACCEPTOR: "A nearby acceptor site may rescue splicing.",
  GC_TO_GT_DONOR: "Changes a GC donor to the canonical GT, which likely keeps splicing intact.",
  "5UTR_SPLICE": "A splice variant in the 5' UTR.",
  "3UTR_SPLICE": "A splice variant in the 3' UTR.",
};

const FLAGS: Record<string, string> = {
  SINGLE_EXON: "The LoF falls in a single exon transcript.",
  NAGNAG_SITE: "The LoF is a splice variant that falls into a NAGNAG sequence, which may indicate a frame-restoring splice site.",
  PHYLOCSF_WEAK: "The exon is weakly conserved across species.",
  PHYLOCSF_UNLIKELY_ORF:
    "The LoF falls in an exon that exhibits a pattern of conservation typical of a protein-coding exon, but the " +
    "reading frame is likely offset.",
  NON_CAN_SPLICE: "The LoF is a splice variant that falls in a non-canonical splice site (not GT..AG).",
  NO_EXON_NUMBER: "Variants where no exon number is indicated (apparently because the variant overlaps an intron).",
  PHYLOCSF_TOO_SHORT: "The exon is too short to judge its conservation.",
  NON_CAN_SPLICE_SURR: "The exon is flanked by non-canonical splice sites."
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
