import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type {
  AnnotatedCohortVariant,
  CohortVariantRow,
  FilteredVariantRow,
  FilteredVariantWithStats,
} from "../../types/results";
import ReviewView from "./ReviewView";

const ENRICHED: AnnotatedCohortVariant = {
  annotated: true,
  variant: "2-122517541-C-G",
  gene: "LDLR",
  consequence: "Missense",
  proteinChange: "p.Arg123Gly",
  aouSubpopulation: "AFR",
  aouAf: 0.012,
  aouAc: 24,
  aouAn: 2000,
  aouPopulations: [
    { population: "EUR", af: 0.0004, ac: 4, an: 10000 },
    { population: "AFR", af: 0.012, ac: 24, an: 2000 },
  ],
  aouAllAf: 0.0012,
  aouAllAc: 28,
  aouAllAn: 24000,
  gnomadSubpopulation: "AFR",
  gnomadAf: 0.01,
  gnomadAc: 100,
  gnomadAn: 10000,
  gnomadPopulations: [{ population: "AFR", af: 0.01, ac: 100, an: 10000 }],
  gnomadAllAf: 0.002,
  gnomadAllAc: 200,
  gnomadAllAn: 100000,
  clinvarSignificance: "Pathogenic",
  clinvarStars: 2,
  clinvarHasConflicts: false,
  clinvarConditions: [],
  clinvarLastUpdated: null,
  spliceAi: 0.02,
  plof: "HC",
  plofFilters: [],
  plofFlags: [],
};

const FLAT: AnnotatedCohortVariant = {
  ...ENRICHED,
  variant: "1-100-A-T",
  gene: "MYH7",
  aouSubpopulation: "EUR",
  aouAllAc: 300,
  aouAllAn: 20000,
  clinvarSignificance: null,
  plof: null,
  plofFilters: [],
  plofFlags: [],
};

const UNSEEN: CohortVariantRow = { annotated: false, variant: "7-55181378-G-A" };

const MATCHED: FilteredVariantRow[] = [
  {
    variant: "2-122517541-C-G",
    gene: "LDLR",
    consequence: "Missense",
    hasStats: true,
    cohortAc: 6,
    cohortAn: 200,
    cohortAf: 0.03,
    homozygotes: 0,
    heterozygotes: 6,
    clinvarPlpInTrans: 1,
    unsupportedReason: null,
  },
  {
    variant: "1-100-A-T",
    gene: "MYH7",
    consequence: "Missense",
    hasStats: true,
    cohortAc: 3,
    cohortAn: 200,
    cohortAf: 0.015,
    homozygotes: 0,
    heterozygotes: 3,
    clinvarPlpInTrans: 0,
    unsupportedReason: null,
  },
  { variant: "7-55181378-G-A", gene: null, consequence: null, hasStats: false, unsupportedReason: null },
];

const ANCESTRY = [
  { label: "EUR", count: 60, percent: 60, color: "#000" },
  { label: "AFR", count: 40, percent: 40, color: "#000" },
];

function renderView(initialVariant?: string) {
  render(
    <ReviewView
      cohortVariants={[FLAT, ENRICHED, UNSEEN]}
      filteredVariants={MATCHED}
      phenotypes={["Familial hypercholesterolemia"]}
      participantCount={100}
      ancestryBreakdown={ANCESTRY}
      initialVariant={initialVariant}
    />,
  );
}

describe("ReviewView", () => {
  afterEach(cleanup);

  it("opens on the best-supported signal with its verdict, evidence and the two comparison tables", () => {
    renderView();

    expect(screen.getByRole("heading", { name: "Review" })).toBeInTheDocument();
    expect(screen.queryByText("vs. all participants")).not.toBeInTheDocument();
    const rail = screen.getByRole("navigation", { name: /best-supported first/ });
    const items = within(rail).getAllByRole("button");
    // Variant over gene, the fold change on the right: the supported signal first, the
    // three-allele row (inconclusive under the interval rule) second, nothing to compare last.
    // Only a verdict gets a fold change; an inconclusive point estimate isn't shown as a finding.
    expect(items.map((item) => item.textContent)).toEqual(["2-122517541-C-GLDLR26×", "1-100-A-TMYH7", "7-55181378-G-A"]);
    // Each falls under its group's label, which stands in for a legend.
    expect(rail).toHaveTextContent(/^Departs from cohort-wide1.*Too few alleles1.*No comparison1/);
    expect(items[1]).toHaveAttribute("title", "Inconclusive: too few alleles");
    expect(items[0]).toHaveAttribute("aria-current", "true");

    const verdict = screen.getByRole("status");
    expect(verdict).toHaveTextContent(/^Enriched26×/);
    expect(verdict).toHaveTextContent(
      "6 alleles observed among participants with Familial hypercholesterolemia, 0.23 expected at the cohort-wide rate: more than chance can explain.",
    );

    // Four tiles: p with its Bonferroni figure, the odds ratio with its interval, carriers, and
    // observed vs expected with the ancestry-adjusted expectation.
    const evidence = screen.getByRole("region", { name: /^Evidence/ });
    // Two tests, not three: the variant with no comparison ran none, so it doesn't count.
    expect(evidence).toHaveTextContent("< 0.001< 0.001 after Bonferroni, 2 tests");
    expect(evidence).toHaveTextContent("3395% CI 11 – 86");
    expect(evidence).toHaveTextContent("6 vs 0.231.0 expected adjusting for ancestry");
    expect(evidence).toHaveTextContent("6 of 1000 hom · 6 het · 1 P/LP in trans");
    // Each tile closes with what its result means, in plain words.
    expect(within(evidence).getAllByRole("paragraph").map((p) => p.textContent)).toEqual([
      "This difference is unlikely to be due to chance, even after correcting for the 2 variants searched.",
      "This allele is more common in this group than in the rest of the cohort.",
      "Of 100 people with Familial hypercholesterolemia, 6 were carriers of this allele.",
      "This group carries about 26× the expected number of copies for its size.",
    ]);
    // Each of the four tiles explains itself; the section title doesn't need to.
    expect(within(evidence).getAllByRole("button", { name: "More information" })).toHaveLength(4);

    // The variant leads the header on its own; gene, consequence and protein change are facts on the right.
    const header = screen.getAllByText("2-122517541-C-G").map((el) => el.closest("header")).find(Boolean)!;
    expect(header).toHaveTextContent(/^2-122517541-C-GGeneLDLRConsequence.+Protein changep\.Arg123GlyClinVar/);
    // Identity badges are labelled, and pLOF shows even when LOFTEE scored it.
    expect(screen.getAllByText("LDLR").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByTitle(/ClinVar classification/)).toHaveTextContent("ClinVar");
    expect(screen.getByTitle(/LOFTEE loss-of-function call/)).toHaveTextContent("pLOFHC");

    // Head to head is a true two-column comparison: every row has both values.
    const headToHead = screen.getByRole("region", { name: /^Head to head/ });
    expect(within(headToHead).queryByText("—")).not.toBeInTheDocument();
    expect(within(headToHead).getByRole("row", { name: /^Participants/ })).toHaveTextContent("12,000100");
    expect(within(headToHead).getByRole("row", { name: /^Allele frequency/ })).toHaveTextContent("0.00120.0300");
    expect(within(headToHead).getByRole("row", { name: /^AC \/ AN/ })).toHaveTextContent("28 / 24,0006 / 200");
    expect(within(headToHead).getByRole("row", { name: /^Highest ancestry/ })).toHaveTextContent("AFR0.0120EUR60% of matched");
    expect(within(headToHead).queryByText(/gnomAD/)).not.toBeInTheDocument();

    // Only ancestry groups with a share of the cohort or a frequency are listed: EUR and AFR here, not AMR.
    expect(screen.getByRole("row", { name: /^AFR/ })).toHaveTextContent("40% (40)0.012024 / 2,0000.0100");
    expect(screen.queryByRole("row", { name: /^AMR/ })).not.toBeInTheDocument();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
  });

  it("steps through the rail with the buttons and arrow keys, and explains a variant with nothing to compare", () => {
    renderView();

    fireEvent.click(screen.getByRole("button", { name: "Next variant" }));
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    // Three alleles can't support a verdict, whatever the point estimate.
    expect(screen.getByRole("status")).toHaveTextContent(/^Inconclusive/);
    expect(screen.getByRole("status")).toHaveTextContent(/Too few alleles to say/);
    expect(screen.getAllByText("MYH7").length).toBeGreaterThan(0);

    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("No comparison");
    expect(screen.getByRole("button", { name: "Next variant" })).toBeDisabled();

    fireEvent.keyDown(document, { key: "ArrowLeft" });
    fireEvent.keyDown(document, { key: "ArrowLeft" });
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous variant" })).toBeDisabled();
  });

  it("leaves arrow keys to controls outside the rail and stepper", () => {
    renderView();
    // An info control in the detail has nothing to do with stepping.
    const info = screen.getAllByRole("button", { name: "More information" })[0];
    const onInfo = fireEvent.keyDown(info, { key: "ArrowRight" });
    expect(onInfo).toBe(true); // not defaultPrevented
    expect(screen.getByText("1 of 3")).toBeInTheDocument();

    // Editable text keeps its caret movement.
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.appendChild(editable);
    fireEvent.keyDown(editable, { key: "ArrowDown" });
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    editable.remove();

    // The rail's own entries and the stepper's buttons are where the shortcut belongs.
    const rail = screen.getByRole("navigation", { name: /best-supported first/ });
    const stepped = fireEvent.keyDown(within(rail).getAllByRole("button")[0], { key: "ArrowRight" });
    expect(stepped).toBe(false); // defaultPrevented
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("button", { name: "Next variant" }), { key: "ArrowRight" });
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
  });

  it("keeps a stepped-past entry's border transparent and moves focus with the selection", () => {
    renderView();
    const rail = screen.getByRole("navigation", { name: /best-supported first/ });
    const [first, second] = within(rail).getAllByRole("button");

    first.focus();
    fireEvent.keyDown(document, { key: "ArrowRight" });
    // The selected style's borderColor is replaced, not deleted, when the selection moves on;
    // deleting it would leave the border in the text color.
    expect(first.style.borderColor).toBe("transparent");
    expect(second).toHaveAttribute("aria-current", "true");
    expect(second).toHaveFocus();
  });

  it("leaves the odds ratio undetermined, with the reason, when the counts allow only one table", () => {
    const stats = (cohortAc: number, cohortAn: number): FilteredVariantRow => ({
      ...(MATCHED[0] as FilteredVariantWithStats),
      cohortAc,
      cohortAn,
      cohortAf: cohortAc / cohortAn,
    });
    const renderOne = (aouAllAc: number, aouAllAn: number, matched: FilteredVariantRow) =>
      render(
        <ReviewView
          cohortVariants={[{ ...ENRICHED, aouAllAc, aouAllAn }]}
          filteredVariants={[matched]}
          phenotypes={["Familial hypercholesterolemia"]}
          participantCount={100}
          ancestryBreakdown={ANCESTRY}
        />,
      );

    // Nobody carries the allele, matched or otherwise.
    renderOne(0, 24000, stats(0, 200));
    expect(screen.getByRole("region", { name: /^Evidence/ })).toHaveTextContent(/—no carriers on either side/);
    cleanup();

    // Every allele is a carrier in both groups: not a ratio of 1.
    renderOne(10, 10, stats(4, 4));
    const evidence = screen.getByRole("region", { name: /^Evidence/ });
    expect(evidence).toHaveTextContent(/—every allele is a carrier on both sides/);
    expect(evidence).not.toHaveTextContent(/carrier on both sides.*95% CI/);
  });

  it("names several conditions as alternatives in the verdict sentence", () => {
    render(
      <ReviewView
        cohortVariants={[ENRICHED]}
        filteredVariants={[MATCHED[0]]}
        phenotypes={["Familial hypercholesterolemia", "Hypertrophic cardiomyopathy"]}
        participantCount={100}
        ancestryBreakdown={ANCESTRY}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      /among participants with Familial hypercholesterolemia or Hypertrophic cardiomyopathy/,
    );
  });

  it("compares nothing for a variant the API marks unsupported, and says why", () => {
    const chrY = { ...ENRICHED, variant: "Y-2787412-C-T" };
    render(
      <ReviewView
        cohortVariants={[chrY]}
        filteredVariants={[{ variant: "Y-2787412-C-T", gene: null, consequence: null, hasStats: false, unsupportedReason: "CHR_Y" }]}
        phenotypes={["Familial hypercholesterolemia"]}
        participantCount={100}
        ancestryBreakdown={ANCESTRY}
      />,
    );

    const verdict = screen.getByRole("status");
    expect(verdict).toHaveTextContent("No comparison");
    expect(verdict).toHaveTextContent("chrY is not supported for phenotype-matched cohorts. Learn more");
    // Learn more is offered once, at the end of the verdict's sentence.
    expect(screen.getAllByRole("button", { name: "Learn more" })).toHaveLength(1);
    expect(within(verdict).getByRole("button", { name: "Learn more" })).toBeInTheDocument();
    // Head to head keeps the cohort-wide column; one cell stands in for the whole matched one.
    const headToHead = screen.getByRole("region", { name: /^Head to head/ });
    const unsupportedCell = within(headToHead).getByText("Not supported on chrY");
    expect(unsupportedCell).toHaveAttribute("rowspan", "4");
    expect(within(headToHead).getAllByRole("row").slice(1).map((row) => row.children.length)).toEqual([3, 2, 2, 2]);
    // No evidence section, and none of the matched figures or ancestry shares.
    expect(screen.queryByText("Fisher's exact p")).not.toBeInTheDocument();
    expect(screen.queryByText(/% \(\d+\)/)).not.toBeInTheDocument();
    expect(screen.queryByText(/% of matched/)).not.toBeInTheDocument();
  });

  it("explains a row whose matched counts exceed the cohort-wide ones instead of comparing them", () => {
    // Six matched carriers against three cohort-wide: impossible if the matched are part of the
    // cohort, so the sources disagree. No test runs, and the row says why.
    render(
      <ReviewView
        cohortVariants={[{ ...ENRICHED, aouAllAc: 3 }]}
        filteredVariants={[MATCHED[0]]}
        phenotypes={["Familial hypercholesterolemia"]}
        participantCount={100}
        ancestryBreakdown={ANCESTRY}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("No comparison");
    expect(screen.getByRole("status")).toHaveTextContent(/exceed the cohort-wide counts/);
    expect(screen.queryByRole("region", { name: /^Evidence/ })).not.toBeInTheDocument();
    const rail = screen.getByRole("navigation", { name: /best-supported first/ });
    expect(rail).toHaveTextContent(/^No comparison1/);
  });

  it("can open on a given variant, and jumps on a rail click", () => {
    renderView("1-100-A-T");
    expect(screen.getByText("2 of 3")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /2-122517541-C-G/ }));
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
  });
});
