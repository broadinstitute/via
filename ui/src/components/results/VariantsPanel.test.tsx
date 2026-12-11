import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnnotatedCohortVariant, CohortVariantRow, FilteredVariantRow } from "../../types/results";
import VariantsPanel from "./VariantsPanel";
import { mergeVariantRows } from "../../utils/comparison";
import { buildVariantsTsv } from "../../utils/tsv/variantsTsv";

/** A cell by its full text, which can span elements (the italic program name). */
const cellWithText = (text: string) => (_: string, element: Element | null) =>
  element?.tagName === "TD" && element.textContent === text;

// In All of Us, but not in gnomAD.
const IN_AOU_ONLY: AnnotatedCohortVariant = {
  annotated: true,
  variant: "2-122517541-C-G",
  gene: "LDLR",
  consequence: "Missense",
  proteinChange: "p.Arg123Gly",
  aouSubpopulation: "AFR",
  aouAf: 0.012,
  aouAc: 24,
  aouAn: 2000,
  aouPopulations: [{ population: "AFR", af: 0.012, ac: 24, an: 2000 }],
  aouAllAf: 0.0012,
  aouAllAc: 28,
  aouAllAn: 24000,
  gnomadSubpopulation: null,
  gnomadAf: null,
  gnomadAc: null,
  gnomadAn: null,
  gnomadPopulations: [],
  gnomadAllAf: null,
  gnomadAllAc: null,
  gnomadAllAn: null,
  clinvarSignificance: "Pathogenic",
  clinvarStars: 2,
  clinvarHasConflicts: false,
  clinvarConditions: [],
  clinvarLastUpdated: null,
  spliceAi: 0.042,
  plof: null,
  plofFilters: [],
  plofFlags: [],
};

const NOT_IN_AOU: CohortVariantRow = { annotated: false, variant: "7-55181378-G-A" };

const MATCHED: FilteredVariantRow = {
  variant: "2-122517541-C-G",
  gene: "LDLR",
  consequence: "Missense",
  hasStats: true,
  cohortAc: 2,
  cohortAn: 98,
  cohortAf: 0.0204,
  homozygotes: 0,
  heterozygotes: 2,
  clinvarPlpInTrans: 0,
  unsupportedReason: null,
};

const UNSUPPORTED_CHR_Y: FilteredVariantRow = {
  variant: "Y-2787412-C-T",
  gene: null,
  consequence: null,
  hasStats: false,
  unsupportedReason: "CHR_Y",
};

const NOT_MATCHED: FilteredVariantRow = { variant: "7-55181378-G-A", gene: null, consequence: null, hasStats: false, unsupportedReason: null };

function renderPanel(
  cohortVariants: CohortVariantRow[],
  filteredVariants: FilteredVariantRow[],
  props: Partial<React.ComponentProps<typeof VariantsPanel>> = {},
) {
  render(
    <VariantsPanel
      cohortVariants={cohortVariants}
      filteredVariants={filteredVariants}
      hasPhenotypeFilter={filteredVariants.length > 0}
      participantCount={49}
      phenotypes={["Tetralogy of Fallot"]}
      {...props}
    />,
  );
}

describe("VariantsPanel", () => {
  afterEach(cleanup);

  it("downloads the masked TSV, and says on the button that small counts are hidden", async () => {
    let exported: Blob | undefined;
    const createObjectURL = vi.fn((blob: Blob) => {
      exported = blob;
      return "blob:export";
    });
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      renderPanel([IN_AOU_ONLY], [MATCHED]);
      const button = screen.getByRole("button", { name: "Export TSV" });
      expect(button).toHaveAccessibleDescription(
        /^In the exported file, values that reveal counts of 1 to 19 participants will be obfuscated or display ranges/,
      );

      fireEvent.click(button);
      expect(click).toHaveBeenCalled();
      // What goes in the file is tested in utils/tsv/variantsTsv.test.ts; here, that the button sends it.
      expect(await exported!.text()).toBe(buildVariantsTsv(mergeVariantRows([IN_AOU_ONLY], [MATCHED])));
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("marks a ClinVar or pLOF cell whose badge carries a caveat, and no other", () => {
    const caveats: AnnotatedCohortVariant = {
      ...IN_AOU_ONLY,
      variant: "1-55063542-C-A",
      clinvarHasConflicts: true,
      plof: "HC",
      plofFlags: ["PHYLOCSF_WEAK"],
    };
    const lowConfidence: AnnotatedCohortVariant = { ...IN_AOU_ONLY, variant: "1-5086253-A-T", plof: "LC", plofFilters: ["ANC_ALLELE"] };
    const clean: AnnotatedCohortVariant = { ...IN_AOU_ONLY, variant: "1-498083-TGATCAA-T", plof: "HC" };
    renderPanel([caveats, lowConfidence, clean], []);

    const markedCells = (variant: string) =>
      Array.from(screen.getByText(variant).closest("tr")!.querySelectorAll("[data-cell-note]")).map(
        (marker) => marker.closest("td")!,
      );
    const caveatRow = screen.getByText("1-55063542-C-A").closest("tr")!;
    expect(markedCells("1-55063542-C-A")).toEqual([
      within(caveatRow).getByRole("link", { name: /^ClinVar: Pathogenic/ }).closest("td"),
      within(caveatRow).getByText("HC").closest("td"),
    ]);
    expect(markedCells("1-5086253-A-T")).toHaveLength(1);
    expect(markedCells("1-498083-TGATCAA-T")).toEqual([]);
  });

  it("explains the corner marker under the table, only while some cell has one", () => {
    const clean: AnnotatedCohortVariant = { ...IN_AOU_ONLY, variant: "1-498083-TGATCAA-T", plof: "HC" };
    renderPanel([clean], []);
    expect(screen.queryByTestId("cellNoteLegend")).not.toBeInTheDocument();
    cleanup();

    renderPanel([clean, { ...IN_AOU_ONLY, variant: "1-5086253-A-T", plof: "LC", plofFilters: ["ANC_ALLELE"] }], []);
    expect(screen.getByTestId("cellNoteLegend")).toHaveTextContent("Hover over marked cells for more details.");
  });

  it("explains the dash under the table, only while some cell shows one", () => {
    renderPanel([{ ...IN_AOU_ONLY, plof: null }], []);
    expect(screen.getByTestId("notAvailableLegend")).toHaveTextContent("No data available for this cell.");
    cleanup();

    // Every figure present, and gnomAD absent as a whole, which reads as a message, not a dash.
    renderPanel([{ ...IN_AOU_ONLY, plof: "HC" }], []);
    expect(document.querySelector("table [data-not-available]")).toBeNull();
    expect(screen.queryByTestId("notAvailableLegend")).not.toBeInTheDocument();
  });

  it("puts the cohort-wide and matched figures for a variant in one row, annotations last", () => {
    renderPanel([IN_AOU_ONLY], [MATCHED]);

    const headers = screen.getAllByRole("columnheader").map((th) => th.textContent?.trim());
    expect(headers.indexOf("pLOF")).toBeGreaterThan(headers.findIndex((h) => h?.startsWith("P/LP in trans")));
    // ClinVar rides with the identity columns, right after the consequence.
    expect(headers.indexOf("ClinVar")).toBe(headers.indexOf("Consequence") + 1);

    const row = screen.getByText("2-122517541-C-G").closest("tr")!;
    expect(row).toHaveTextContent("LDLR");
    // The protein change rides under the consequence in one pinned cell.
    expect(within(row).getByText("Missense").closest("td")).toHaveTextContent("Missensep.Arg123Gly");
    expect(row).toHaveTextContent("24 / 2,000");
    expect(row).toHaveTextContent("Not observed in gnomAD");
    // The frequency sits over its counts in one cell.
    const matchedFreq = within(row).getByText("0.0204").closest("td")!;
    expect(matchedFreq).toHaveTextContent("0.02042 / 98");
    expect(within(row).getByText("0.0120").closest("td")).toHaveTextContent("0.012024 / 2,000");
    // The ClinVar badge opens the variant's ClinVar page; with no URL from the backend, a search for it.
    expect(within(row).getByRole("link", { name: /^ClinVar: Pathogenic/ })).toHaveAttribute(
      "href",
      "https://www.ncbi.nlm.nih.gov/clinvar/?term=2-122517541-C-G",
    );
    expect(screen.getAllByRole("columnheader", { name: "Max subpop" })).toHaveLength(2);
    expect(screen.getByRole("columnheader", { name: /^Hom/ })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /^Het/ })).toBeInTheDocument();
    expect(row).not.toHaveTextContent("0 / 2");
    expect(screen.queryByRole("columnheader", { name: /AF ratio/ })).not.toBeInTheDocument();
    // The visible label is the group's name and the count; the condition is left to the strip
    // (and to the header's tooltip).
    // The source row names the sources; within All of Us, a scope row says which participants each
    // side describes. The max-subpopulation caveat sits in the column header over the badge.
    expect(screen.getByRole("columnheader", { name: "All participants" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "gnomAD" })).toBeInTheDocument();
    const matchedHeader = screen.getByRole("columnheader", { name: /^Phenotype-matched participants/ });
    expect(matchedHeader).toHaveTextContent(/^Phenotype-matched participants\s*49/);
    expect(screen.getAllByRole("columnheader", { name: "All of Us" }).length).toBeGreaterThan(0);
    // The panel header carries no scope chips; the strip and the scope row say it.
    expect(screen.queryByText("49 with Tetralogy of Fallot")).not.toBeInTheDocument();
  });

  it("keeps the matched columns without a phenotype filter, holding a prompt to add one", () => {
    const onAddPhenotypeFilter = vi.fn();
    renderPanel([IN_AOU_ONLY, NOT_IN_AOU], [], { phenotypes: [], onAddPhenotypeFilter });

    const matchedHeader = screen.getByRole("columnheader", { name: /^Phenotype-matched participants/ });
    // No count to show yet.
    expect(matchedHeader).not.toHaveTextContent(/\d/);
    expect(screen.getByRole("columnheader", { name: /^Hom/ })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /^P\/LP in trans/ })).toBeInTheDocument();

    // One cell across the four matched columns and down every row.
    const prompt = screen.getByTestId("phenotype-prompt-cell");
    expect(prompt).toHaveAttribute("colspan", "5");
    expect(prompt).toHaveAttribute("rowspan", "2");
    expect(within(prompt).getByTestId("phenotype-filter-illustration")).toBeInTheDocument();
    expect(prompt).toHaveTextContent("Compare with a phenotype");

    fireEvent.click(within(prompt).getByRole("button", { name: "Add phenotype filter" }));
    expect(onAddPhenotypeFilter).toHaveBeenCalledOnce();
    // The click stays in the prompt rather than expanding the row it belongs to.
    expect(screen.queryByRole("button", { name: "Collapse row for more detail" })).not.toBeInTheDocument();

    // The matched block moves to the end, past the annotations.
    const headers = screen.getAllByRole("columnheader").map((th) => th.textContent?.trim());
    expect(headers.findIndex((h) => h?.startsWith("P/LP in trans"))).toBeGreaterThan(headers.indexOf("pLOF"));
    expect(headers.indexOf("pLOF")).toBeGreaterThan(headers.indexOf("ClinVar"));
    expect(screen.getByRole("columnheader", { name: /^Phenotype-matched participants/ })).toHaveAttribute("colspan", "5");
    const firstRow = screen.getByText("2-122517541-C-G").closest("tr")!;
    expect(firstRow.lastElementChild).toBe(prompt);

    // A variant not in All of Us spans one message from the first scrolling column up to the
    // prompt: four source and two annotation columns. Gene, Consequence and ClinVar, being
    // pinned, stay a cell of their own, so they hold still while the message scrolls.
    const message = screen.getByText(cellWithText("Not observed in All of Us"));
    expect(message).toHaveAttribute("colspan", "6");
    expect(message.previousElementSibling).toHaveAttribute("colspan", "3");
    expect(message.nextElementSibling).toBeNull();
  });

  it("says no one matched when a picked phenotype matched nobody", () => {
    renderPanel([IN_AOU_ONLY], [], { onAddPhenotypeFilter: () => {} });

    const prompt = screen.getByTestId("phenotype-prompt-cell");
    expect(prompt).toHaveTextContent("No matched participants");
    expect(prompt).toHaveTextContent("Tetralogy of Fallot");
    expect(within(prompt).getByRole("button", { name: "Change phenotype" })).toBeInTheDocument();
  });

  it("runs the prompt through an expanded row's detail", () => {
    renderPanel([IN_AOU_ONLY, NOT_IN_AOU], []);

    fireEvent.click(screen.getByText("7-55181378-G-A"));
    expect(screen.getByTestId("phenotype-prompt-cell")).toHaveAttribute("rowspan", "3");
    const detail = screen.getByText("Look up in gnomAD ↗").closest("td")!;
    // Everything before the prompt: four pinned, four source and three annotation columns.
    expect(detail).toHaveAttribute("colspan", "11");
    expect(detail.nextElementSibling).toBeNull();
    // No button without somewhere to send it.
    expect(within(screen.getByTestId("phenotype-prompt-cell")).queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows a chrY variant's matched columns as unsupported, not as figures", () => {
    const chrY: AnnotatedCohortVariant = { ...IN_AOU_ONLY, variant: "Y-2787412-C-T" };
    renderPanel([IN_AOU_ONLY, chrY], [MATCHED, { ...UNSUPPORTED_CHR_Y, variant: "Y-2787412-C-T" }]);

    const yRow = screen.getByText("Y-2787412-C-T").closest("tr")!;
    expect(yRow).toHaveTextContent("chrY is not supported for phenotype-matched cohorts");
    expect(within(yRow).queryByRole("button", { name: "More information" })).not.toBeInTheDocument();

    // Learn more opens the explanation, with the report linked inside, without toggling the row.
    fireEvent.click(within(yRow).getByRole("button", { name: "Learn more" }));
    const dialog = screen.getByRole("dialog", { name: "chrY and phenotype-matched cohorts" });
    expect(within(dialog).getByRole("link", { name: /Known Issue #5 in the CDRv9 Quality Report/ })).toHaveAttribute(
      "href",
      "https://support.researchallofus.org/hc/en-us/article_attachments/55135196701076",
    );
    expect(within(dialog).getByRole("form", { name: "Contact us" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.getElementById("variant-detail-Y-2787412-C-T")).not.toBeInTheDocument();

    // Other chromosomes keep their figures and don't get the message.
    const autosomeRow = screen.getByText("2-122517541-C-G").closest("tr")!;
    expect(autosomeRow).toHaveTextContent("0.0204");
    expect(autosomeRow).not.toHaveTextContent("chrY is not supported");
  });

  it("says it couldn't parse an entry that isn't a variant ID, rather than that it wasn't observed", () => {
    renderPanel([{ annotated: false, variant: '"5-173232894-C-T",' }], []);

    expect(screen.getByText(cellWithText("Couldn't parse variant"))).toBeInTheDocument();
    expect(screen.queryByText(cellWithText("Not observed in All of Us"))).not.toBeInTheDocument();
  });

  it("spans a variant that isn't in All of Us with one message across every scrolling data column", () => {
    renderPanel([NOT_IN_AOU], [NOT_MATCHED]);

    const message = screen.getByText(cellWithText("Not observed in All of Us"));
    // Four source, four matched, two annotation. The pinned Gene, Consequence and ClinVar columns
    // are one empty cell before it, so the pinned block keeps its edge on this row too.
    expect(message).toHaveAttribute("colspan", "11");
    expect(message.previousElementSibling).toHaveAttribute("colspan", "3");
    expect(message.previousElementSibling).toHaveTextContent("");
    expect(message.getAttribute("title")).toMatch(/only includes variants observed in All of Us/);
    // One line of text, but the same row height as the two-line rows around it.
    expect(message).toHaveStyle({ height: "46px" });
    expect(screen.queryByText("Not observed in gnomAD")).not.toBeInTheDocument();
    // The row keeps its expand control.
    const row = message.closest("tr")!;
    expect(within(row).getByRole("button", { name: "Expand row for more detail" })).toBeInTheDocument();
  });

  it("merges only the matched columns when All of Us has the variant but no matched statistics", () => {
    renderPanel([IN_AOU_ONLY], [{ ...NOT_MATCHED, variant: "2-122517541-C-G", gene: "LDLR", consequence: "Missense" }]);

    // Not "Not observed in All of Us": the row shows an All of Us frequency right beside it.
    expect(screen.queryByText(cellWithText("Not observed in All of Us"))).not.toBeInTheDocument();
    const message = screen.getByText(cellWithText("No matched statistics"));
    expect(message).toHaveAttribute("colspan", "5");
    expect(screen.getByText("LDLR")).toBeInTheDocument();
    expect(screen.getByText("24 / 2,000")).toBeInTheDocument();
  });

  it("points a variant that isn't in All of Us to gnomAD and ClinVar when expanded", () => {
    renderPanel([NOT_IN_AOU], []);
    fireEvent.click(screen.getByRole("button", { name: "Expand row for more detail" }));

    expect(screen.getByRole("link", { name: "Look up in gnomAD ↗" })).toHaveAttribute(
      "href",
      expect.stringContaining("7-55181378-G-A"),
    );
    expect(screen.getByRole("link", { name: "Look up in ClinVar ↗" })).toHaveAttribute(
      "href",
      "https://www.ncbi.nlm.nih.gov/clinvar/?term=7-55181378-G-A",
    );
  });

  it("opens Review on a variant from its expanded detail, but not for one missing from All of Us or without a handler", () => {
    const onReview = vi.fn();
    renderPanel([IN_AOU_ONLY, NOT_IN_AOU], [MATCHED, NOT_MATCHED], { onReview });
    // Nothing in the row itself: the action lives with the detail.
    expect(screen.queryByRole("button", { name: /Review this variant/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Expand row for more detail" })[0]);
    const detail = document.getElementById("variant-detail-2-122517541-C-G")!;
    fireEvent.click(within(detail).getByRole("button", { name: "Review this variant" }));
    expect(onReview).toHaveBeenCalledWith("2-122517541-C-G");
    // Opening Review leaves the row as it was.
    expect(document.getElementById("variant-detail-2-122517541-C-G")).toBeInTheDocument();

    // A variant not in All of Us has nothing to review, so its (empty) detail offers no button.
    fireEvent.click(screen.getByRole("button", { name: "Expand row for more detail" }));
    const missing = document.getElementById("variant-detail-7-55181378-G-A")!;
    expect(within(missing).getByText(/Not observed in/)).toBeInTheDocument();
    expect(within(missing).queryByRole("button", { name: /Review this variant/ })).not.toBeInTheDocument();
    expect(onReview).toHaveBeenCalledTimes(1);
    cleanup();

    renderPanel([IN_AOU_ONLY], [MATCHED]);
    fireEvent.click(screen.getByRole("button", { name: "Expand row for more detail" }));
    expect(screen.queryByRole("button", { name: /Review/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("sorts from the header's button, reporting the state on the column header", () => {
    renderPanel([IN_AOU_ONLY, NOT_IN_AOU], []);

    const gene = screen.getByRole("columnheader", { name: /^Gene/ });
    expect(gene).not.toHaveAttribute("aria-sort");
    // Each sort button names its column, so the fourteen of them are told apart by name alone.
    fireEvent.click(screen.getByRole("button", { name: "Sort Gene" }));
    expect(gene).toHaveAttribute("aria-sort", "ascending");
    expect(screen.getByRole("button", { name: "Gene sorted ascending; change sort" })).toBeInTheDocument();
    // The variant column, not a sort key, keeps its resting state and name.
    expect(screen.getByRole("columnheader", { name: /^Variant/ })).not.toHaveAttribute("aria-sort");
    expect(screen.getByRole("button", { name: "Sort Variant" })).toBeInTheDocument();
  });

  it("pins the expand, Variant, Gene, Consequence and ClinVar columns while the rest scroll", () => {
    renderPanel([IN_AOU_ONLY], [MATCHED]);

    const row = screen.getByText("2-122517541-C-G").closest("tr")!;
    const cells = within(row).getAllByRole("cell");
    cells.slice(0, 5).forEach((cell) => expect(cell).toHaveStyle({ position: "sticky" }));
    expect(cells[5]).not.toHaveStyle({ position: "sticky" });
    // The header's name carries its sort button's too.
    expect(screen.getByRole("columnheader", { name: /^Variant/ })).toHaveStyle({ position: "sticky" });

    // A "not observed" cell that spans past the pinned columns scrolls with the rest.
    cleanup();
    renderPanel([NOT_IN_AOU], []);
    expect(screen.getByText(cellWithText("Not observed in All of Us"))).not.toHaveStyle({ left: "0px" });
  });

  describe("odds ratio column", () => {
    const ENRICHED: FilteredVariantRow = { ...MATCHED, cohortAc: 12, cohortAn: 98, cohortAf: 12 / 98 };

    it("sits after the matched columns, before the gnomAD columns", () => {
      renderPanel([IN_AOU_ONLY], [ENRICHED]);
      const headers = screen.getAllByRole("columnheader").map((th) => th.textContent?.trim() ?? "");
      const odds = headers.findIndex((h) => /^Odds ratio/.test(h));
      expect(odds).toBeGreaterThan(headers.findIndex((h) => h.startsWith("P/LP in trans")));
      // The gnomAD columns start at the second "Max subpop" (the first is All of Us's).
      expect(odds).toBeLessThan(headers.lastIndexOf("Max subpop"));
    });

    /** The odds ratio's cell: four cells right of the matched frequency (Hom, Het, P/LP in trans between). */
    const oddsCell = (matchedAf: string) => {
      let cell: HTMLElement = screen.getByText(matchedAf).closest("td")!;
      for (let i = 0; i < 4; i++) cell = cell.nextElementSibling as HTMLElement;
      return cell;
    };

    it("names the interval in the header, as the frequency header names its counts", () => {
      renderPanel([IN_AOU_ONLY], [ENRICHED]);
      expect(screen.getByRole("columnheader", { name: /^Odds ratio.*95% CI/ })).toBeInTheDocument();
    });

    it("colors the value as Review colors its verdict, with the interval beneath and in the hover", async () => {
      renderPanel([IN_AOU_ONLY], [ENRICHED]);
      const anchor = oddsCell("0.1224").firstElementChild as HTMLElement;
      const [value, interval] = Array.from(anchor.children) as HTMLElement[];
      expect(value).toHaveStyle({ color: "#a32d2d" });
      expect(interval.textContent).toMatch(/^[\d.,e-]+ – [\d.,e∞-]+$/);
      expect(interval).not.toHaveStyle({ color: "#a32d2d" });
      expect(Number(value.textContent!.replace(/,/g, ""))).toBeGreaterThan(1);
      // A visually hidden verdict follows for screen readers, and the cell takes keyboard focus to show the tooltip.
      expect(anchor).toHaveAttribute("tabindex", "0");
      expect(anchor).toHaveTextContent(/— Enriched$/);

      fireEvent.mouseEnter(anchor);
      const tip = await screen.findByText(/^Enriched/);
      expect(tip.textContent).toMatch(/95% CI [\d.,e-]+ – [\d.,e∞-]+$/);

      // Too few matched alleles for an enrichment call: the ratio is shown, greyed.
      cleanup();
      renderPanel([IN_AOU_ONLY], [MATCHED]);
      expect((oddsCell("0.0204").firstElementChild as HTMLElement).children[0]).not.toHaveStyle({ color: "#a32d2d" });
    });

    it("shows an undetermined ratio as unavailable, not as 1", () => {
      // Every allele is an alternate in both the matched group and the cohort: one possible table, no interval.
      const everyAllele = { ...IN_AOU_ONLY, aouAllAc: 10, aouAllAn: 10 };
      renderPanel([everyAllele], [{ ...MATCHED, cohortAc: 4, cohortAn: 4, cohortAf: 1 }]);
      const cell = oddsCell("1.0000");
      expect(cell).toHaveTextContent(/^—$/);
      expect(cell.querySelector("[data-not-available]")).not.toBeNull();
    });

    it("sorts by the ratio once a phenotype filter is set", () => {
      renderPanel([IN_AOU_ONLY], [ENRICHED]);
      expect(screen.getByRole("button", { name: "Sort Odds ratio" })).toBeInTheDocument();
    });
  });
});
