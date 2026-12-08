import { Fragment, type CSSProperties } from "react";
import colors, { alpha, POPMAX_BACKGROUND, sourceTints } from "../../libs/colors";
import { useHover, useHoveredKey } from "../../libs/hooks";
import * as Style from "../../libs/style";
import { ExternalLinkIcon } from "../icons";
import type {
  AnnotatedCohortVariant,
  FilteredVariantWithStats,
  GnomadSubpopCode,
  PopulationFrequency,
  SubpopCode,
  UnsupportedReason,
} from "../../types/results";
import { exactAf, formatAcAn, formatAf, formatInt } from "../../utils/format";
import { ancestryColor, AOU_SUBPOP_CODES, SUBPOP_LABEL } from "../../utils/subpopulations";
import AllOfUs from "../common/AllOfUs";
import NotAvailable from "../elements/NotAvailable";
import { gnomadVariantUrl } from "../../utils/externalLinks";
import SexChromosomeUnsupported from "./SexChromosomeUnsupported";

// The union of both sources' subpopulation vocabularies, alphabetical by code -- a stable order
// so rows line up across variants. AoU has EUR/MID with no gnomAD equivalent; gnomAD has
// ASJ/FIN/NFE with no AoU equivalent, so a population absent from one source's own vocabulary
// (not just absent from this variant) renders as an em dash too, same as missing data.
const ALL_POPULATION_CODES: (SubpopCode | GnomadSubpopCode)[] = [
  "AFR",
  "AMR",
  "ASJ",
  "EAS",
  "EUR",
  "FIN",
  "MID",
  "NFE",
  "OTH",
  "SAS",
];

// "matched" is the phenotype-matched participants' own column group. Its figures are All of Us's
// too, so it's tinted like them; it reports the same ancestry groups as All of Us.
type Source = "aou" | "gnomad" | "matched";

const styles = {
  table: {
    ...Style.table.base,
    borderCollapse: "collapse",
  },
  cell: {
    padding: "1px 10px",
    textAlign: "left",
  },
  populationHeader: {
    color: colors.textSecondary,
    fontWeight: 600,
    verticalAlign: "bottom",
  },
  groupName: {
    fontWeight: 600,
  },
  linkRow: {
    paddingTop: 11,
    fontSize: 11,
    textAlign: "center",
  },
  populationLabel: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    verticalAlign: "top",
  },
  allPopulationsLabel: {
    color: colors.textMuted,
  },
  // Three kinds of "no number", kept apart: a population the source doesn't report at all (not
  // covered), a variant the source has no record of (not observed), and a covered population
  // where the variant simply has no carriers (a real 0, in muted ink).
  notCovered: {
    color: colors.textMuted,
    fontSize: 11,
    fontStyle: "italic",
    textAlign: "center",
    cursor: "help",
  },
  notObserved: {
    color: colors.textMuted,
    fontStyle: "italic",
    textAlign: "center",
    verticalAlign: "middle",
  },
  zeroCarriers: {
    color: colors.textMuted,
  },
  bottomSpacer: {
    height: 12,
    padding: 0,
  },
  linkIcon: { marginLeft: 4, verticalAlign: "-1px" },
  sourceLink: {
    color: "inherit",
    fontWeight: 600,
    textDecoration: "none",
  },
  maxValue: {
    display: "inline-flex",
    alignItems: "center",
    gap: 3,
  },
  maxValueText: Style.elements.trimmedText,
  maxMarker: {
    ...Style.elements.trimmedText,
    padding: "2px 4px",
    borderRadius: 4,
    background: colors.brandNavy,
    color: colors.white,
    fontSize: 9,
    fontWeight: 700,
    letterSpacing: "0.04em",
  },
} as const satisfies Record<string, CSSProperties>;

/** AoU columns lean accent-blue, gnomAD columns stay neutral. */
const SOURCE_INK: Record<Source, string> = {
  aou: colors.textAccent,
  gnomad: colors.textSecondary,
  matched: colors.textAccent,
};

function sourceCellStyle(source: Source, hovered: boolean): CSSProperties {
  const tint =
    source === "matched"
      ? { soft: sourceTints.aou.soft, hover: sourceTints.matched.hover }
      : sourceTints[source];
  return {
    ...styles.cell,
    background: hovered ? tint.hover : tint.soft,
    color: SOURCE_INK[source],
    // A count's "AC / AN" stays on one line, whatever the column's width.
    whiteSpace: "nowrap",
  };
}

/** What names each group in a column header's accessible name. */
const GROUP_NAME: Record<Source, string> = {
  aou: "All of Us",
  gnomad: "gnomAD",
  matched: "Matched participants",
};

/** The heading over each non-gnomAD group's columns. */
const SOURCE_HEADING: Record<"aou" | "matched", string> = {
  aou: "All participants",
  matched: "Phenotype-matched participants",
};

const SOURCE_NAME: Record<Source, string> = {
  aou: "All of Us",
  gnomad: "gnomAD",
  matched: "The matched participants",
};

/** Faint diagonal hatching over a cell's fill, for a population the source doesn't cover. */
function hatched(fill: string): string {
  const line = alpha(colors.textMuted, 0.14);
  return `repeating-linear-gradient(135deg, transparent 0 4px, ${line} 4px 5px), ${fill}`;
}

/**
 * The populations sharing the highest frequency among those with carriers; empty when none have any.
 * Ranked by AC / AN compared exactly (cross-multiplied), not by a rounded AF: the API rounds AF to
 * six places, so 1/2000 and 1/2002 would both arrive as 0.000500 and wrongly tie.
 */
function maxPopulations(counts: { population: string; ac: number | null; an: number | null }[]): Set<string> {
  let best: { ac: number; an: number } | null = null;
  let winners = new Set<string>();
  for (const { population, ac, an } of counts) {
    if (!ac || !an || ac <= 0 || an <= 0) continue;
    // ac / an versus best.ac / best.an, without dividing.
    const order = best === null ? 1 : Math.sign(ac * best.an - best.ac * an);
    if (order > 0) {
      best = { ac, an };
      winners = new Set([population]);
    } else if (order === 0) {
      winners.add(population);
    }
  }
  return winners;
}

/**
 * The populations marked as a source's popmax: the one the VAT names, plus any other with exactly
 * its frequency (a tie). Anchored to the VAT's pick because it may follow rules this table can't
 * see; the same group is badged in the main table. Empty when the VAT names none.
 */
function popmaxWithTies(frequencies: PopulationFrequency[], popmax: string | null): Set<string> {
  if (popmax === null) return new Set();
  const winner = frequencies.find((f) => f.population === popmax);
  if (winner?.af == null) return new Set([popmax]);
  return new Set(frequencies.filter((f) => f.af === winner.af).map((f) => f.population));
}

/** A population's name and colour; the groups beyond the fixed list, such as "Unknown", use their own name and the shared ancestry colours. */
function populationLabel(population: string): string {
  return population in SUBPOP_LABEL ? SUBPOP_LABEL[population as SubpopCode | GnomadSubpopCode] : population;
}

function populationColor(population: string): string {
  return ancestryColor(population);
}

function byPopulation(frequencies: PopulationFrequency[]): Map<string, PopulationFrequency> {
  return new Map(frequencies.map((frequency) => [frequency.population, frequency]));
}

interface FrequencyCellsProps {
  af: number | null | undefined;
  ac: number | null | undefined;
  an: number | null | undefined;
  /** Whether the source reports this population at all. */
  covered: boolean;
  /** Names the population in the not-covered tooltip. */
  populationLabel: string;
  isMax: boolean;
  /** More than one population shares the highest frequency. */
  isTie: boolean;
  source: Source;
  hovered: boolean;
}

function FrequencyCells({ af, ac, an, covered, populationLabel, isMax, isTie, source, hovered }: FrequencyCellsProps) {
  const cellStyle = sourceCellStyle(source, hovered);

  if (!covered) {
    return (
      <td
        colSpan={2}
        style={{ ...cellStyle, ...styles.notCovered, background: hatched(String(cellStyle.background)) }}
        title={
          source === "matched"
            ? `Ancestry predictions have no ${populationLabel} group.`
            : `${SOURCE_NAME[source]} doesn't report a ${populationLabel} population.`
        }
      >
        Not an inferred ancestry category
      </td>
    );
  }

  if (af == null || ac == null || an == null) {
    return (
      <>
        <td style={cellStyle}>
          <NotAvailable />
        </td>
        <td style={cellStyle}>
          <NotAvailable />
        </td>
      </>
    );
  }

  if (ac === 0) {
    const zeroStyle = { ...cellStyle, ...styles.zeroCarriers };
    const title =
      source === "matched"
        ? `No carriers among ${formatInt(an)} alleles in the matched participants with genotype data.`
        : `No carriers among ${formatInt(an)} alleles sampled in ${SOURCE_NAME[source]}.`;
    return (
      <>
        <td style={zeroStyle} title={title}>
          {formatAf(af)}
        </td>
        <td style={zeroStyle} title={title}>
          {formatAcAn(ac, an)}
        </td>
      </>
    );
  }

  // The max cell keeps its highlight ink even while hovered, but gives up its own fill to the
  // hover band so the row still reads as one.
  const valueStyle: CSSProperties = isMax
    ? {
        ...cellStyle,
        background: hovered ? cellStyle.background : POPMAX_BACKGROUND,
        color: colors.textPrimary,
        fontWeight: 600,
      }
    : cellStyle;
  // The MAX marker sits beside the frequency, so that cell gives up some padding rather than
  // spilling the marker over the AC / AN beside it.
  const afStyle: CSSProperties = isMax ? { ...valueStyle, paddingRight: 4 } : valueStyle;

  return (
    <>
      <td style={afStyle}>
        {isMax ? (
          <span style={styles.maxValue}>
            <span style={styles.maxValueText} title={exactAf(af)}>
              {formatAf(af)}
            </span>
            <span style={styles.maxMarker}>{isTie ? "MAX (tie)" : "MAX"}</span>
          </span>
        ) : (
          <span title={exactAf(af)}>{formatAf(af)}</span>
        )}
      </td>
      <td style={valueStyle}>{formatAcAn(ac, an)}</td>
    </>
  );
}

/** The phenotype-matched participants' counts for the variant, when the search has a phenotype filter. */
interface MatchedColumns {
  /** Null when the matched participants have no statistics for this variant. */
  stats: FilteredVariantWithStats | null;
  /** Why there are none, when the variant's chromosome isn't supported. */
  unsupportedReason: UnsupportedReason | null;
}

interface PopulationFrequencyTableProps {
  variant: AnnotatedCohortVariant;
  /**
   * Adds the matched participants beside the two sources, by the same ancestry groups as All of
   * Us. Omit it when the search has no phenotype filter and there are no matched participants.
   */
  matched?: MatchedColumns;
  /**
   * Pixel widths that line the table's columns up with the main table's bands above it: each
   * group's is the matching band's width, and `label` is the first column's. Omit them for a table
   * that sizes itself to its content.
   */
  columnWidths?: PopulationColumnWidths;
}

/** The width of the label column and of each group, for a table aligned with the one above it. */
export type PopulationColumnWidths = { label: number } & Record<Source, number>;

// A group's AF column takes this share of its width, and AC / AN the rest, which holds the longer text.
const AF_SHARE = 0.44;
// What a group's AF column needs for a frequency alone, with a MAX marker, and with a MAX (tie)
// one; its AC / AN column needs room for six-digit counts. A narrow band gives up AF width first,
// since a count overflowing into the next group's column is the worse overlap.
const AF_MIN_WIDTH = { plain: 60, max: 112, tie: 150 } as const;
const ACAN_MIN_WIDTH = 135;

/** The AF column's width within a group's band. */
function afWidth(band: number, marker: keyof typeof AF_MIN_WIDTH): number {
  const wanted = Math.max(band * AF_SHARE, AF_MIN_WIDTH[marker]);
  return Math.max(AF_MIN_WIDTH.plain, Math.min(wanted, band - ACAN_MIN_WIDTH));
}

export default function PopulationFrequencyTable({ variant, matched, columnWidths }: PopulationFrequencyTableProps) {
  const { hoveredKey: hoveredRow, hoverProps: rowHoverProps } = useHoveredKey<string>();
  const { hovered: linkHovered, hoverProps: linkHoverProps } = useHover();

  const aouByPopulation = byPopulation(variant.aouPopulations);
  const gnomadByPopulation = byPopulation(variant.gnomadPopulations);
  const matchedStats = matched?.stats ?? null;
  const matchedByAncestry = new Map((matchedStats?.ancestryStats ?? []).map((stats) => [stats.ancestry, stats]));
  // A source lists every population it covers, with nulls throughout when it has no record of
  // this variant -- in which case its columns become one "not observed" block, as in the cohort
  // table, rather than a column of dashes that reads the same as "not covered".
  const notObserved: Record<"aou" | "gnomad", boolean> = {
    aou: variant.aouAllAc == null && variant.aouPopulations.every((p) => p.ac == null),
    gnomad: variant.gnomadAllAc == null && variant.gnomadPopulations.every((p) => p.ac == null),
  };
  // The fixed populations, then any other ancestry group the matched participants come in -- chiefly
  // "Unknown", the genotyped participants whose prediction is blank, whose alleles are in the totals
  // and so need a row of their own to add up to them. Neither source covers those groups.
  const knownCodes: readonly string[] = ALL_POPULATION_CODES;
  const rowPopulations: string[] = [
    ...ALL_POPULATION_CODES,
    ...Array.from(matchedByAncestry.keys()).filter((ancestry) => !knownCodes.includes(ancestry)),
  ];
  const bodyRowCount = rowPopulations.length;

  // The matched columns' stand-in when there's nothing to show for this variant, in one cell like
  // the sources' "not observed": the reason, if its chromosome isn't supported.
  function matchedUnavailableBlock(firstRow: boolean) {
    if (!firstRow) return null;
    return (
      <td colSpan={2} rowSpan={bodyRowCount} style={{ ...sourceCellStyle("matched", false), ...styles.notObserved }}>
        {matched?.unsupportedReason ? (
          <SexChromosomeUnsupported reason={matched.unsupportedReason} centered />
        ) : (
          "No matched statistics"
        )}
      </td>
    );
  }

  function notObservedBlock(source: "aou" | "gnomad", firstRow: boolean) {
    if (!firstRow) return null;
    return (
      <td colSpan={2} rowSpan={bodyRowCount} style={{ ...sourceCellStyle(source, false), ...styles.notObserved }}>
        Not observed in {source === "aou" ? <AllOfUs /> : SOURCE_NAME[source]}
      </td>
    );
  }

  function headerStyle(source: Source): CSSProperties {
    return { ...sourceCellStyle(source, false), fontWeight: 600 };
  }

  function labelCellStyle(hovered: boolean): CSSProperties {
    return { ...styles.cell, ...(hovered ? { background: colors.surface1 } : undefined) };
  }

  // The groups, left to right, as the main table lays out its bands: All of Us, the matched
  // participants beside it for comparison, then gnomAD.
  const sources: Source[] = matched ? ["aou", "matched", "gnomad"] : ["aou", "gnomad"];

  // Each group is named in a header row above its columns, since the main table's bands that name
  // them scroll out of view for rows farther down the list. gnomAD's heading is the link that opens the
  // variant there, and is left out when gnomAD has no record of it. Screen readers also get the group from each column
  // header's accessible name.
  function columnHeader(source: Source, name: "AF" | "AC / AN") {
    return (
      <th key={`${source}-${name}`} aria-label={`${GROUP_NAME[source]} ${name}`} style={headerStyle(source)}>
        {name}
      </th>
    );
  }

  // A line above the gnomAD columns that opens the variant on gnomAD, where the group header used
  // to be. Only when gnomAD has a record of the variant, so there's something to open; without it
  // there's no line at all, and the column headers are the first row.
  const showLinkRow = variant.gnomadSubpopulation !== null;
  const gnomadLink = (
    <a
      style={{ ...styles.sourceLink, ...(linkHovered ? { color: colors.textAccent } : undefined) }}
      href={gnomadVariantUrl(variant.variant)}
      target="_blank"
      rel="noopener noreferrer"
      title={`Open ${variant.variant} in gnomAD`}
      aria-label={`Open ${variant.variant} in gnomAD (opens in new tab)`}
      onClick={(event) => event.stopPropagation()}
      {...linkHoverProps}
    >
      gnomAD
      <ExternalLinkIcon size={11} style={styles.linkIcon} aria-hidden="true" />
    </a>
  );

  // All of Us and gnomAD mark the VAT's popmax and any exact ties with it; the matched participants
  // have no VAT value, so they mark the highest frequency among groups with carriers. More than one
  // marked group is a tie, and says so.
  const aouMax = popmaxWithTies(variant.aouPopulations, variant.aouSubpopulation);
  const gnomadMax = popmaxWithTies(variant.gnomadPopulations, variant.gnomadSubpopulation);
  const matchedMax = maxPopulations(
    (matchedStats?.ancestryStats ?? [])
      .filter((stats) => (AOU_SUBPOP_CODES as readonly string[]).includes(stats.ancestry))
      .map((stats) => ({ population: stats.ancestry, ac: stats.ac, an: stats.an })),
  );

  /** One group's two cells for a population row. */
  function populationCells(source: Source, population: string, rowIndex: number, hovered: boolean) {
    if (source === "aou") {
      return notObserved.aou ? (
        notObservedBlock("aou", rowIndex === 0)
      ) : (
        <FrequencyCells
          af={aouByPopulation.get(population)?.af}
          ac={aouByPopulation.get(population)?.ac}
          an={aouByPopulation.get(population)?.an}
          covered={aouByPopulation.has(population)}
          populationLabel={populationLabel(population)}
          isMax={aouMax.has(population)}
          isTie={aouMax.size > 1}
          source="aou"
          hovered={hovered}
        />
      );
    }
    if (source === "matched") {
      return matchedStats ? (
        <FrequencyCells
          af={matchedByAncestry.get(population)?.af}
          ac={matchedByAncestry.get(population)?.ac}
          an={matchedByAncestry.get(population)?.an}
          covered={matchedByAncestry.has(population) || (AOU_SUBPOP_CODES as readonly string[]).includes(population)}
          populationLabel={populationLabel(population)}
          isMax={matchedMax.has(population)}
          isTie={matchedMax.size > 1}
          source="matched"
          hovered={hovered}
        />
      ) : (
        matchedUnavailableBlock(rowIndex === 0)
      );
    }
    return notObserved.gnomad ? (
      notObservedBlock("gnomad", rowIndex === 0)
    ) : (
      <FrequencyCells
        af={gnomadByPopulation.get(population)?.af}
        ac={gnomadByPopulation.get(population)?.ac}
        an={gnomadByPopulation.get(population)?.an}
        covered={gnomadByPopulation.has(population)}
        populationLabel={populationLabel(population)}
        isMax={gnomadMax.has(population)}
        isTie={gnomadMax.size > 1}
        source="gnomad"
        hovered={hovered}
      />
    );
  }

  // With widths given, each group takes the width of the matching band in the table above, split
  // between its AF and AC / AN columns, so the figures sit under their own headings there. The
  // first column takes what the ClinVar panel beside it leaves.
  const markers: Record<Source, keyof typeof AF_MIN_WIDTH> = {
    aou: aouMax.size > 1 ? "tie" : aouMax.size === 1 ? "max" : "plain",
    gnomad: gnomadMax.size > 1 ? "tie" : gnomadMax.size === 1 ? "max" : "plain",
    matched: matchedMax.size > 1 ? "tie" : matchedMax.size === 1 ? "max" : "plain",
  };
  const fixedWidths = columnWidths !== undefined;
  const groupWidth = (source: Source) => (columnWidths ? columnWidths[source] : 0);
  // gnomAD is the last group, so it isn't held to its band: its AF column keeps what it needs and
  // its AC / AN column takes whatever the panel has left to the right, with the band's width (or
  // what the two need, if more) as the least the table spans. The other groups line up with their
  // bands exactly.
  const gnomadAfWidth = Math.max(groupWidth("gnomad") * AF_SHARE, AF_MIN_WIDTH[markers.gnomad]);
  const othersWidth = columnWidths
    ? columnWidths.label + sources.filter((source) => source !== "gnomad").reduce((total, source) => total + groupWidth(source), 0)
    : 0;
  const tableStyle: CSSProperties = fixedWidths
    ? {
        ...styles.table,
        tableLayout: "fixed",
        width: "100%",
        minWidth: othersWidth + Math.max(groupWidth("gnomad"), gnomadAfWidth + ACAN_MIN_WIDTH),
      }
    : styles.table;

  return (
    <table style={tableStyle}>
      {fixedWidths && (
        <colgroup>
          <col style={{ width: columnWidths.label }} />
          {sources.flatMap((source) =>
            source === "gnomad"
              ? [<col key="gnomad-af" style={{ width: gnomadAfWidth }} />, <col key="gnomad-acan" />]
              : [
                  <col key={`${source}-af`} style={{ width: afWidth(groupWidth(source), markers[source]) }} />,
                  <col key={`${source}-acan`} style={{ width: groupWidth(source) - afWidth(groupWidth(source), markers[source]) }} />,
                ],
          )}
        </colgroup>
      )}
      <thead>
        <tr>
          <th rowSpan={2} style={{ ...styles.cell, ...styles.populationHeader }}>
            Population
          </th>
          {sources.map((source) =>
            source === "gnomad" ? (
              <td key={source} colSpan={2} style={{ ...sourceCellStyle(source, false), ...styles.linkRow }}>
                {showLinkRow ? gnomadLink : null}
              </td>
            ) : (
              <th key={source} colSpan={2} scope="colgroup" style={{ ...headerStyle(source), ...styles.linkRow, ...styles.groupName }}>
                {SOURCE_HEADING[source]}
              </th>
            ),
          )}
        </tr>
        <tr>
          {sources.flatMap((source) =>
            // A source with no record of the variant has one "not observed" block, not columns to head.
            source !== "matched" && notObserved[source]
              ? [<th key={`${source}-none`} colSpan={2} aria-hidden="true" style={headerStyle(source)} />]
              : [columnHeader(source, "AF"), columnHeader(source, "AC / AN")],
          )}
        </tr>
      </thead>
      <tbody>
        {rowPopulations.map((population, rowIndex) => {
          const hovered = hoveredRow === population;
          return (
            <tr key={population} {...rowHoverProps(population)}>
              <td style={labelCellStyle(hovered)}>
                <span style={styles.populationLabel}>
                  <span style={Style.colorDot(populationColor(population))} />
                  {populationLabel(population)}
                </span>
              </td>
              {sources.map((source) => (
                <Fragment key={source}>{populationCells(source, population, rowIndex, hovered)}</Fragment>
              ))}
            </tr>
          );
        })}
        {[0, 1].map((spacer) => (
          <tr key={spacer} aria-hidden="true">
            <td style={styles.bottomSpacer} />
            {sources.flatMap((source) => [
              <td key={`${source}-af`} style={{ ...sourceCellStyle(source, false), ...styles.bottomSpacer }} />,
              <td key={`${source}-acan`} style={{ ...sourceCellStyle(source, false), ...styles.bottomSpacer }} />,
            ])}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
