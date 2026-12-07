import type { CSSProperties } from "react";
import colors from "../../libs/colors";
import { useHover } from "../../libs/hooks";
import type { UnsupportedReason } from "../../types/results";
import { ExternalLinkIcon } from "../icons";

const KNOWN_ISSUE_URL = "https://support.researchallofus.org/hc/en-us/article_attachments/55135196701076";

const styles = {
  wrap: { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 },
  wrapCentered: { alignItems: "center", textAlign: "center" },
  link: { color: colors.textAccent, fontSize: 11, fontWeight: 600, textDecoration: "none" },
  linkHover: { textDecoration: "underline" },
  // A margin rather than a space, so the hover underline stops at the text.
  linkIcon: { marginLeft: 4, verticalAlign: "-1px" },
} as const satisfies Record<string, CSSProperties>;

/**
 * Stands in for every phenotype-matched figure of a chrX or chrY variant, in the table and in
 * Review (`centered` for the table's merged cell). Males have one copy of either, so their allele
 * numbers aren't two per participant, and the counts don't take that into account yet. chrY also
 * links to the All of Us report that documents its own problem.
 */
export default function SexChromosomeUnsupported({
  reason,
  centered = false,
}: {
  reason: UnsupportedReason;
  centered?: boolean;
}) {
  const { hovered, hoverProps } = useHover();
  const chromosome = reason === "CHR_X" ? "chrX" : "chrY";
  return (
    <span style={{ ...styles.wrap, ...(centered ? styles.wrapCentered : undefined) }}>
      <span>{chromosome} is not supported for phenotype-matched cohorts</span>
      {reason === "CHR_Y" && (
      <a
        style={{ ...styles.link, ...(hovered ? styles.linkHover : undefined) }}
        href={KNOWN_ISSUE_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => event.stopPropagation()}
        {...hoverProps}
      >
        See Known Issue #5 in the CDRv9 Quality Report
        <ExternalLinkIcon size={11} style={styles.linkIcon} aria-hidden="true" />
      </a>
      )}
    </span>
  );
}
