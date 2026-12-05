import type { CSSProperties } from "react";
import colors from "../../libs/colors";
import { useHover } from "../../libs/hooks";
import { SUPPORT_EMAIL } from "../../utils/mailto";
import LearnMore, { type LearnMoreContent } from "../common/LearnMore";
import { ExternalLinkIcon } from "../icons";
import AllOfUs from "../common/AllOfUs.tsx";

const KNOWN_ISSUE_URL = "https://support.researchallofus.org/hc/en-us/article_attachments/55135196701076";

const styles = {
  wrap: { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 },
  wrapCentered: { alignItems: "center", textAlign: "center" },
  paragraph: { margin: "0 0 12px" },
  reportLink: { color: colors.textAccent, fontWeight: 600, textDecoration: "none" },
  reportLinkHover: { textDecoration: "underline" },
  linkIcon: { marginLeft: 4, verticalAlign: "-1px" },
} as const satisfies Record<string, CSSProperties>;

function KnownIssueLink() {
  const { hovered, hoverProps } = useHover();
  return (
    <a
      style={{ ...styles.reportLink, ...(hovered ? styles.reportLinkHover : undefined) }}
      href={KNOWN_ISSUE_URL}
      target="_blank"
      rel="noopener noreferrer"
      {...hoverProps}
    >
      Known Issue #5 in the CDRv9 Quality Report
      <ExternalLinkIcon size={11} style={styles.linkIcon} aria-hidden="true" />
    </a>
  );
}

const LEARN_MORE: LearnMoreContent = {
  learnMoreContents: (
    <>
      <p style={styles.paragraph}>
        VIA is unable to show phenotype-matched statistics for variants on chromosome Y. <AllOfUs /> lists chromosome Y
        as a known issue in the CDR v9 genomic data, so VIA leaves these values out rather than show values
        that could be incorrect. Everything else about the variant is still shown.
      </p>
      <p style={{ ...styles.paragraph, marginBottom: 0 }}>
        For more details, see <KnownIssueLink />.
      </p>
    </>
  ),
  contactUs: {
    contactEmail: SUPPORT_EMAIL,
    defaultMessageTitle: "VIA: chrY variants in phenotype-matched cohorts",
  },
};

/**
 * Stands in for every phenotype-matched figure of a chromosome Y variant, in the table and in
 * Review (`centered` for the table's merged cell): the message, then a Learn more link to the
 * reason, the All of Us report that documents it, and a way to ask about it.
 */
export default function ChrYUnsupported({ centered = false }: { centered?: boolean }) {
  return (
    <span style={{ ...styles.wrap, ...(centered ? styles.wrapCentered : undefined) }}>
      <span>chrY is not supported for phenotype-matched cohorts</span>
      <LearnMore title="chrY and phenotype-matched cohorts" {...LEARN_MORE} />
    </span>
  );
}
