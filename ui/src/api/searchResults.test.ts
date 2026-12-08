import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchSearchResults } from "./searchResults";

const EMPTY_RESPONSE = {
  searchSummary: { variantsRaw: "1-1-A-G", variantsEnteredCount: 1, variantsLimit: 50 },
  conditionSearch: null,
  ancestryBreakdown: [],
  ageBreakdown: [],
  cohortVariants: [],
  filteredVariants: [],
};

function stubFetch(response: object = EMPTY_RESPONSE) {
  const fetchMock = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(response) }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("fetchSearchResults", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends one conditionConceptIds param per concept, in the order given", async () => {
    const fetchMock = stubFetch();

    await fetchSearchResults({ variants: ["1-1-A-G", "2-2-C-T"], conditionConceptIds: [9000040, 9000010] });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/search?variants=1-1-A-G&variants=2-2-C-T&conditionConceptIds=9000040&conditionConceptIds=9000010",
    );
  });

  /** Conditions are OR'd, so the same set in another order is the same search, and one request. */
  it("shares one request between the same concepts in a different order", async () => {
    const fetchMock = stubFetch();

    const first = fetchSearchResults({ variants: ["3-3-G-A"], conditionConceptIds: [9000010, 9000060] });
    const second = fetchSearchResults({ variants: ["3-3-G-A"], conditionConceptIds: [9000060, 9000010] });

    expect(await second).toBe(await first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("is a different search with a different set of concepts", async () => {
    const fetchMock = stubFetch();

    await fetchSearchResults({ variants: ["4-4-A-C"], conditionConceptIds: [9000010] });
    await fetchSearchResults({ variants: ["4-4-A-C"], conditionConceptIds: [9000010, 9000040] });
    await fetchSearchResults({ variants: ["4-4-A-C"] });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/search?variants=4-4-A-C");
  });

  it("keeps the reason a variant's matched stats are unsupported", async () => {
    stubFetch({
      ...EMPTY_RESPONSE,
      filteredVariants: [
        {
          variant: "Y-49049039-C-A",
          gene: "PALB2",
          consequence: "Splice site",
          hasStats: false,
          unsupportedReason: "CHR_Y",
          cohortAc: null,
          cohortAn: null,
          cohortAf: null,
          homozygotes: null,
          heterozygotes: null,
          clinvarPlpInTrans: null,
          afRatio: null,
        },
        { variant: "1-5-A-G", gene: null, consequence: null, hasStats: false, unsupportedReason: null },
      ],
    });

    const results = await fetchSearchResults({ variants: ["Y-49049039-C-A", "1-5-A-G"], conditionConceptIds: [9000010] });

    expect(results.filteredVariants[0]).toMatchObject({ variant: "Y-49049039-C-A", unsupportedReason: "CHR_Y" });
    expect(results.filteredVariants[1]).toMatchObject({ unsupportedReason: null });
  });

  it("keeps a matched variant's per-ancestry counts, and a null P/LP in trans as null", async () => {
    stubFetch({
      ...EMPTY_RESPONSE,
      filteredVariants: [
        {
          variant: "1-5-A-G",
          gene: "MYH7",
          consequence: "Missense",
          hasStats: true,
          unsupportedReason: null,
          cohortAc: 7,
          cohortAn: 300,
          cohortAf: 0.023333,
          homozygotes: 1,
          heterozygotes: 5,
          clinvarPlpInTrans: null,
          afRatio: 4.5,
          ancestryStats: [
            { ancestry: "EUR", ac: 5, an: 200, af: 0.025, homozygotes: 1, heterozygotes: 3 },
            { ancestry: "AFR", ac: 2, an: 100, af: 0.02, homozygotes: 0, heterozygotes: 2 },
          ],
        },
      ],
    });

    const results = await fetchSearchResults({ variants: ["1-5-A-G"], conditionConceptIds: [9000040] });

    expect(results.filteredVariants[0]).toMatchObject({
      hasStats: true,
      clinvarPlpInTrans: null,
      ancestryStats: [
        { ancestry: "EUR", ac: 5, an: 200 },
        { ancestry: "AFR", ac: 2, an: 100 },
      ],
    });
  });

  it("colours the ancestry and age breakdowns itself, since the API sends no colours", async () => {
    stubFetch({
      ...EMPTY_RESPONSE,
      ageBreakdown: [
        { label: "18–29", count: 7, percent: 70 },
        { label: "70+", count: 3, percent: 30 },
      ],
      ancestryBreakdown: [
        { label: "EUR", count: 6, percent: 60 },
        { label: "XYZ", count: 3, percent: 30 },
        { label: "Unknown", count: 1, percent: 10 },
      ],
    });

    const results = await fetchSearchResults({ variants: ["1-1-A-G"], conditionConceptIds: [777] });

    expect(results.ancestryBreakdown.map((segment) => segment.color)).toEqual(["#F9C854", "#8A8584", "#E3E0DF"]);
    expect(results.ageBreakdown.map((segment) => segment.color)).toEqual(["#B8DCEF", "#17456F"]);
  });

  it("keeps CHR_X as a reason too", async () => {
    stubFetch({
      ...EMPTY_RESPONSE,
      filteredVariants: [
        { variant: "X-5-A-G", gene: "DMD", consequence: null, hasStats: false, unsupportedReason: "CHR_X", ancestryStats: [] },
      ],
    });

    const results = await fetchSearchResults({ variants: ["X-5-A-G"], conditionConceptIds: [9000010] });

    expect(results.filteredVariants[0]).toMatchObject({ unsupportedReason: "CHR_X" });
  });
});
