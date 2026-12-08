import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { AnnotatedCohortVariant, FilteredVariantWithStats } from "../../types/results";
import PopulationFrequencyTable from "./PopulationFrequencyTable";

function makeVariant(overrides: Partial<AnnotatedCohortVariant> = {}): AnnotatedCohortVariant {
  return {
    annotated: true,
    variant: "1-12345-A-G",
    gene: "SCN1A",
    consequence: "Missense",
    proteinChange: "p.Arg1Gly",
    aouSubpopulation: "EUR",
    aouAf: 0.02,
    aouAc: 20,
    aouAn: 1000,
    // All of Us reports EUR and MID, but not gnomAD's ASJ, FIN or NFE.
    aouPopulations: [
      { population: "EUR", af: 0.02, ac: 20, an: 1000 },
      { population: "AFR", af: 0.01, ac: 10, an: 1000 },
      { population: "AMR", af: 0.01, ac: 5, an: 500 },
      { population: "EAS", af: 0.01, ac: 5, an: 500 },
      { population: "SAS", af: 0.01, ac: 5, an: 500 },
      { population: "MID", af: 0, ac: 0, an: 500 },
      { population: "OTH", af: 0.01, ac: 5, an: 500 },
    ],
    aouAllAf: 0.012,
    aouAllAc: 30,
    aouAllAn: 2500,
    gnomadSubpopulation: null,
    gnomadAf: null,
    gnomadAc: null,
    gnomadAn: null,
    // gnomAD covers its populations but has no record of this variant.
    gnomadPopulations: [
      { population: "AFR", af: null, ac: null, an: null },
      { population: "NFE", af: null, ac: null, an: null },
    ],
    gnomadAllAf: null,
    gnomadAllAc: null,
    gnomadAllAn: null,
    clinvarSignificance: null,
    clinvarStars: null,
    clinvarHasConflicts: false,
    clinvarConditions: [],
    clinvarLastUpdated: null,
    spliceAi: null,
    plof: null,
    plofFilters: [],
    plofFlags: [],
    ...overrides,
  } as AnnotatedCohortVariant;
}

describe("PopulationFrequencyTable", () => {
  afterEach(cleanup);

  it("marks a population the source doesn't report as not covered, naming it in the tooltip", () => {
    render(<PopulationFrequencyTable variant={makeVariant()} />);

    const notCovered = screen.getAllByText("Not an inferred ancestry category");
    // ASJ, FIN and NFE for All of Us.
    expect(notCovered).toHaveLength(3);
    expect(notCovered.map((cell) => cell.getAttribute("title"))).toContain(
      "All of Us doesn't report a Finnish population.",
    );
  });

  it("collapses a source with no record of the variant into one not-observed block", () => {
    render(<PopulationFrequencyTable variant={makeVariant()} />);

    const block = screen.getByText("Not observed in gnomAD");
    expect(block).toHaveAttribute("colspan", "2");
    // Every population row.
    expect(block).toHaveAttribute("rowspan", "10");
  });

  it("opens the variant in gnomAD from a line above the gnomAD columns, only when gnomAD has a record of it", () => {
    const { unmount } = render(<PopulationFrequencyTable variant={makeVariant({ gnomadSubpopulation: "NFE", gnomadAllAc: 1 })} />);
    const link = screen.getByRole("link", { name: "Open 1-12345-A-G in gnomAD (opens in new tab)" });
    expect(link).toHaveAttribute("href", "https://gnomad.broadinstitute.org/variant/1-12345-A-G");
    expect(link).toHaveTextContent(/^gnomAD$/);
    // On its own line over the gnomAD group, not in a column header beside the AC / AN label.
    expect(link.closest("td")).toHaveAttribute("colspan", "2");
    expect(link.closest("thead")).not.toBeNull();
    expect(link.closest("th")).toBeNull();
    expect(screen.getByRole("columnheader", { name: "gnomAD AC / AN" })).toHaveTextContent(/^AC \/ AN$/);
    unmount();

    // Without a record there's nothing to open, so no gnomAD heading or link; the other group names stay.
    render(<PopulationFrequencyTable variant={makeVariant()} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByText(/^gnomAD$/)).not.toBeInTheDocument();
    expect(screen.getByText("All participants")).toBeInTheDocument();
    // gnomAD has no record, so its AF and AC / AN headings are left out too; All of Us keeps its own.
    expect(screen.queryByRole("columnheader", { name: "gnomAD AF" })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "gnomAD AC / AN" })).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "All of Us AF" })).toBeInTheDocument();
  });

  it("keeps a covered population with no carriers as a real zero, explained in its tooltip", () => {
    render(<PopulationFrequencyTable variant={makeVariant()} />);

    expect(screen.getByText("0 / 500")).toHaveAttribute("title", "No carriers among 500 alleles sampled in All of Us.");
  });

  describe("matched participants", () => {
    const stats: FilteredVariantWithStats = {
      hasStats: true,
      variant: "1-12345-A-G",
      gene: "SCN1A",
      consequence: "Missense",
      unsupportedReason: null,
      cohortAc: 7,
      cohortAn: 300,
      cohortAf: 0.023333,
      homozygotes: 1,
      heterozygotes: 5,
      clinvarPlpInTrans: null,
      afRatio: 1.9,
      ancestryStats: [
        { ancestry: "EUR", ac: 5, an: 200, af: 0.025, homozygotes: 1, heterozygotes: 3 },
        // No carriers, but there are participants to have been one: a real zero.
        { ancestry: "AFR", ac: 0, an: 100, af: 0, homozygotes: 0, heterozygotes: 0 },
      ],
    };

    it("marks the matched group with the highest frequency, skipping groups with no carriers", () => {
      render(<PopulationFrequencyTable variant={makeVariant({ gnomadAllAc: 1 })} matched={{ stats, unsupportedReason: null }} />);

      const row = screen.getByText("European").closest("tr")!;
      const markers = within(row).getAllByText("MAX");
      // The matched marker is the one in the cell holding the matched frequency.
      const matchedAf = within(row).getByText("5 / 200").previousElementSibling!;
      expect(matchedAf).toContainElement(markers[markers.length - 1]);
      // Africans have no carriers, so no marker there however the zero compares.
      expect(within(screen.getByText("African/African American").closest("tr")!).queryByText("MAX")).toBeNull();
    });

    it("adds a row for matched groups beyond the fixed list, such as Unknown, so the rows add up to the totals", () => {
      const withUnknown = {
        ...stats,
        cohortAc: 9,
        ancestryStats: [
          ...stats.ancestryStats,
          { ancestry: "Unknown", ac: 2, an: 40, af: 0.05, homozygotes: 0, heterozygotes: 2 },
        ],
      };
      const { container } = render(
        <PopulationFrequencyTable variant={makeVariant({ gnomadAllAc: 1 })} matched={{ stats: withUnknown, unsupportedReason: null }} />,
      );

      const row = screen.getByText("Unknown").closest("tr")!;
      expect(within(row).getByText("2 / 40")).toBeInTheDocument();
      // Neither source reports it, so their cells say so; the table has one body row more than usual.
      expect(within(row).getAllByText("Not an inferred ancestry category")).toHaveLength(2);
      expect(container.querySelectorAll("tbody tr")).toHaveLength(10 + 1 + 2);
    });

    it("shows a cohort made only of Unknown participants instead of dashes", () => {
      const onlyUnknown = {
        ...stats,
        ancestryStats: [{ ancestry: "Unknown", ac: 2, an: 40, af: 0.05, homozygotes: 0, heterozygotes: 2 }],
      };
      render(<PopulationFrequencyTable variant={makeVariant()} matched={{ stats: onlyUnknown, unsupportedReason: null }} />);

      expect(screen.getByText("2 / 40")).toBeInTheDocument();
    });

    it("ranks matched groups by AC / AN, not by the API's rounded AF", () => {
      // Both arrive as 0.0005, but 1/2000 is higher than 1/2002.
      const close = {
        ...stats,
        ancestryStats: [
          { ancestry: "EUR", ac: 1, an: 2000, af: 0.0005, homozygotes: 0, heterozygotes: 1 },
          { ancestry: "AFR", ac: 1, an: 2002, af: 0.0005, homozygotes: 0, heterozygotes: 1 },
        ],
      };
      render(<PopulationFrequencyTable variant={makeVariant({ gnomadAllAc: 1 })} matched={{ stats: close, unsupportedReason: null }} />);

      expect(within(screen.getByText("European").closest("tr")!).getByText("1 / 2,000").previousElementSibling).toHaveTextContent(/^.*MAX$/);
      expect(within(screen.getByText("African/African American").closest("tr")!).getByText("1 / 2,002").previousElementSibling).not.toHaveTextContent("MAX");
    });

    it("marks every matched group sharing the highest frequency as a tie", () => {
      const tied = {
        ...stats,
        ancestryStats: [
          { ancestry: "EUR", ac: 5, an: 200, af: 0.025, homozygotes: 1, heterozygotes: 3 },
          { ancestry: "AFR", ac: 3, an: 120, af: 0.025, homozygotes: 0, heterozygotes: 3 },
        ],
      };
      render(<PopulationFrequencyTable variant={makeVariant({ gnomadAllAc: 1 })} matched={{ stats: tied, unsupportedReason: null }} />);

      for (const label of ["European", "African/African American"]) {
        const row = screen.getByText(label).closest("tr")!;
        const af = within(row).getByText(label === "European" ? "5 / 200" : "3 / 120").previousElementSibling!;
        expect(af).toHaveTextContent("MAX (tie)");
      }
    });

    it("puts the matched participants between All of Us and gnomAD, as the main table does", () => {
      render(<PopulationFrequencyTable variant={makeVariant({ gnomadAllAc: 1 })} matched={{ stats, unsupportedReason: null }} />);

      // The European row: All of Us's counts, then the matched participants', then gnomAD's.
      const row = screen.getByText("European").closest("tr")!;
      const cells = within(row).getAllByRole("cell").map((cell) => cell.textContent);
      expect(cells.indexOf("20 / 1000")).toBeLessThan(cells.indexOf("5 / 200"));
      expect(cells.indexOf("5 / 200")).toBeGreaterThan(-1);
      // Each group's columns are also named for it in the accessible name, beside its heading.
      expect(
        screen.getAllByRole("columnheader").map((th) => th.getAttribute("aria-label")),
      ).toEqual([
        null,
        null,
        null,
        "All of Us AF",
        "All of Us AC / AN",
        "Matched participants AF",
        "Matched participants AC / AN",
        "gnomAD AF",
        "gnomAD AC / AN",
      ]);
    });

    it("names the groups in a header row over their columns, with no All populations row", () => {
      render(<PopulationFrequencyTable variant={makeVariant()} matched={{ stats, unsupportedReason: null }} />);

      for (const name of ["All participants", "Phenotype-matched participants"]) {
        const heading = screen.getByRole("columnheader", { name });
        expect(heading).toHaveAttribute("colspan", "2");
        expect(heading.closest("thead")).not.toBeNull();
      }
      expect(screen.queryByText("All populations")).not.toBeInTheDocument();
      expect(screen.queryByText("7 / 300")).not.toBeInTheDocument();
    });

    it("marks the VAT's popmax and any group tied with its frequency, and nothing the VAT didn't name", () => {
      const tied = makeVariant({
        aouSubpopulation: "AFR",
        aouPopulations: [
          { population: "EUR", af: 0.03, ac: 30, an: 1000 },
          { population: "AFR", af: 0.01, ac: 10, an: 1000 },
          { population: "AMR", af: 0.01, ac: 5, an: 500 },
        ],
      });
      render(<PopulationFrequencyTable variant={tied} />);

      // The VAT's pick wins even though EUR's frequency is higher; AMR ties with it.
      const marked = screen.getAllByText("MAX (tie)").map((el) => el.closest("tr")!.textContent);
      expect(marked).toHaveLength(2);
      expect(marked.join()).toContain("African");
      expect(marked.join()).toContain("Latino");
      expect(within(screen.getByText("European").closest("tr")!).queryByText(/MAX/)).toBeNull();
    });

    it("sizes its columns to the widths it's given, each group split between AF and AC / AN", () => {
      const { container } = render(
        <PopulationFrequencyTable
          variant={makeVariant()}
          matched={{ stats, unsupportedReason: null }}
          columnWidths={{ label: 200, aou: 400, matched: 300, gnomad: 400 }}
        />,
      );

      const widths = Array.from(container.querySelectorAll("col")).map((col) => parseFloat((col as HTMLElement).style.width));
      expect(widths).toEqual([200, 176, 224, 132, 168, 176, NaN]);
      expect(container.querySelector("table")).toHaveStyle({ tableLayout: "fixed", width: "100%", minWidth: "1300px" });
    });

    it("keeps room for large counts in a narrow band, taking it from the AF column", () => {
      const { container } = render(
        <PopulationFrequencyTable
          variant={makeVariant()}
          columnWidths={{ label: 200, aou: 230, matched: 200, gnomad: 230 }}
        />,
      );

      const widths = Array.from(container.querySelectorAll("col")).map((col) => parseFloat((col as HTMLElement).style.width));
      // 230 - 135 leaves the AF column 95, under the 104 a MAX marker wants but over the plain floor.
      expect(widths.slice(1, 3)).toEqual([95, 135]);
    });

    it("sizes itself to its content without widths", () => {
      const { container } = render(<PopulationFrequencyTable variant={makeVariant()} matched={{ stats, unsupportedReason: null }} />);

      expect(container.querySelector("colgroup")).toBeNull();
    });

    it("adds no matched columns without a phenotype filter", () => {
      render(<PopulationFrequencyTable variant={makeVariant()} />);

      expect(screen.queryByRole("columnheader", { name: /^Matched participants/ })).not.toBeInTheDocument();
    });

    it("shows each ancestry group's AF and AC / AN", () => {
      render(<PopulationFrequencyTable variant={makeVariant()} matched={{ stats, unsupportedReason: null }} />);

      expect(screen.getByText("5 / 200")).toBeInTheDocument();
      // A group with participants and no carriers is a zero, with its own tooltip.
      expect(screen.getByText("0 / 100")).toHaveAttribute(
        "title",
        "No carriers among 100 alleles in the matched participants with genotype data.",
      );
    });

    it("leaves a group nobody matched in as dashes rather than inventing a zero", () => {
      render(<PopulationFrequencyTable variant={makeVariant()} matched={{ stats, unsupportedReason: null }} />);

      // AMR, EAS, SAS, MID and OTH have no matched participants: a dash in both of each row's matched
      // cells, and nothing else on the table is missing a value (gnomAD is one block).
      expect(screen.getAllByText("—")).toHaveLength(10);
      expect(screen.queryByText("0 / 0")).not.toBeInTheDocument();
      // ASJ, FIN and NFE aren't ancestry groups All of Us has, whoever is matched: three more than before.
      expect(screen.getAllByText("Not an inferred ancestry category")).toHaveLength(6);
    });

    it("says there are no statistics, in one block, when the matched participants have none", () => {
      render(<PopulationFrequencyTable variant={makeVariant()} matched={{ stats: null, unsupportedReason: null }} />);

      const block = screen.getByText("No matched statistics");
      expect(block).toHaveAttribute("colspan", "2");
      expect(block).toHaveAttribute("rowspan", "10");
    });

    it("says why when the variant's chromosome isn't supported", () => {
      render(<PopulationFrequencyTable variant={makeVariant()} matched={{ stats: null, unsupportedReason: "CHR_X" }} />);

      expect(screen.getByText("chrX is not supported for phenotype-matched cohorts")).toBeInTheDocument();
    });
  });
});
