import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { fetchDataSourceVersions, UNKNOWN_VERSION } from "../api/dataSourceVersions";
import colors from "../libs/colors";

// A bar above the search form when this deployment is pointed at a VAT or CDR the API has no
// source versions for, so some of what a result is read from is unidentified. It names the VAT or
// CDR version that isn't recognized, and its value, not each source that depends on it. The search still works;
// the bar says so, and says to treat the results with care. Nothing is shown while the
// versions load or if they can't be fetched: the settings panel is where that failure is explained.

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
} as const satisfies Record<string, CSSProperties>;

export default function UnrecognizedSourcesBanner() {
  const [unrecognized, setUnrecognized] = useState<string[]>([]);

  useEffect(() => {
    fetchDataSourceVersions()
      .then((sources) => {
        if (!Array.isArray(sources)) return;
        const labels = sources
          .filter((source) => source.version === UNKNOWN_VERSION)
          .map((source) => {
            const label = source.dependsOn ? `${INPUT_LABELS[source.dependsOn]} version` : `${source.name} version`;
            return source.dependsOnValue ? `${label} (${source.dependsOnValue})` : label;
          });
        setUnrecognized([...new Set(labels)]);
      })
      .catch((err: unknown) => console.error("Failed to load data source versions", err));
  }, []);

  if (unrecognized.length === 0) return null;

  return (
    <div role="alert" style={styles.banner}>
      <span style={styles.strong}>Unrecognized data.</span> VIA doesn't recognize the{" "}
      {unrecognized.join(" or the ")}, so its results may not be reliable. Use them at your own risk, and please
      contact support.
    </div>
  );
}
