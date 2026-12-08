import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { fetchDataSourceVersions, UNKNOWN_VERSION } from "../api/dataSourceVersions";
import colors from "../libs/colors";

// A bar above the search form when this deployment is pointed at a VAT or CDR the API has no
// source versions for, so some of what a result is read from is unidentified. It names the VAT or
// CDR version that isn't recognized, and its value, not each source that depends on it. The search still works;
// the bar says so, and says to treat the results with care. Nothing is shown while the
// versions load or if they can't be fetched: the settings panel is where that failure is explained.

const SUPPORT_EMAIL = "workbench-support@verily.com";
const SUPPORT_SUBJECT = "VIA: data source not found";

/** An input VIA has no source versions for: "VAT version", say, and the value in use. */
interface Unrecognized {
  label: string;
  value: string | null;
}

/** A support email that already says what wasn't recognized, so the user has nothing to fill in. */
function supportHref(unrecognized: Unrecognized[]): string {
  const lines = unrecognized.map(({ label, value }) => `- ${label}: ${value ?? "unknown"}`);
  const body = ["VIA doesn't recognize the following:", "", ...lines].join("\r\n");
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(SUPPORT_SUBJECT)}&body=${encodeURIComponent(body)}`;
}

const INPUT_LABELS = { vat: "VAT", cdr: "CDR" } as const;

const styles = {
  banner: {
    padding: "10px 20px",
    background: colors.bgWarning,
    color: colors.textWarning,
    borderBottom: `1px solid ${colors.textWarning}`,
    fontSize: 13,
    lineHeight: 1.5,
    textAlign: "center",
  },
  strong: {
    fontWeight: 700,
  },
  // The bar's own ink, underlined: a link in a tinted bar that doesn't borrow the page's link colour.
  link: {
    color: "inherit",
    fontWeight: 600,
    textDecoration: "underline",
  },
} as const satisfies Record<string, CSSProperties>;

export default function UnrecognizedSourcesBanner() {
  const [unrecognized, setUnrecognized] = useState<Unrecognized[]>([]);

  useEffect(() => {
    fetchDataSourceVersions()
      .then((sources) => {
        if (!Array.isArray(sources)) return;
        const found = sources
          .filter((source) => source.version === UNKNOWN_VERSION)
          .map((source) => ({
            label: source.dependsOn ? `${INPUT_LABELS[source.dependsOn]} version` : `${source.name} version`,
            value: source.dependsOnValue ?? null,
          }));
        // Every source that depends on the same VAT or CDR reports it; name each one once.
        const distinct = new Map(found.map((item) => [`${item.label}\u0000${item.value}`, item]));
        setUnrecognized([...distinct.values()]);
      })
      .catch((err: unknown) => console.error("Failed to load data source versions", err));
  }, []);

  if (unrecognized.length === 0) return null;

  return (
    <div role="alert" style={styles.banner}>
      <span style={styles.strong}>Unrecognized data.</span> VIA doesn't recognize the{" "}
      {unrecognized.map(({ label, value }) => (value ? `${label} (${value})` : label)).join(" or the ")}, so its results may not be reliable. Use them at your own risk, and please{" "}
      <a href={supportHref(unrecognized)} style={styles.link}>
        contact support
      </a>
      .
    </div>
  );
}
