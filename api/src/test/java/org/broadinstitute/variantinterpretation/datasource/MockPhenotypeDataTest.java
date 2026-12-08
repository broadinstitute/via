package org.broadinstitute.variantinterpretation.datasource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.util.List;
import java.util.Map;
import org.broadinstitute.variantinterpretation.model.BreakdownSegment;
import org.broadinstitute.variantinterpretation.model.CohortVariant;
import org.broadinstitute.variantinterpretation.model.FilteredVariant;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class MockPhenotypeDataTest {

  /** The point of scaling: the donut has to total the real count shown beside it, exactly. */
  @ParameterizedTest
  @ValueSource(ints = {1, 2, 7, 49, 978, 12_345})
  void breakdowns_sumToTheParticipantCount(int participants) {
    assertThat(total(MockPhenotypeData.ageBreakdown(participants))).isEqualTo(participants);
  }

  /** The design mock-ups' own numbers come back unchanged at the size they were drawn for. */
  @Test
  void ageBreakdown_keepsTheMockupCountsAt978() {
    assertThat(MockPhenotypeData.ageBreakdown(978))
        .extracting(BreakdownSegment::getLabel, BreakdownSegment::getCount)
        .containsExactly(
            tuple("18–29", 78), tuple("30–39", 137), tuple("40–49", 210),
            tuple("50–59", 256), tuple("60–69", 215), tuple("70+", 82));
  }

  /** A small cohort can't populate every group; empty ones are dropped, not listed as 0. */
  @Test
  void breakdowns_leaveOutGroupsThatGetNobody() {
    List<BreakdownSegment> segments = MockPhenotypeData.ageBreakdown(3);

    assertThat(segments).allMatch(segment -> segment.getCount() > 0);
    assertThat(segments).extracting(BreakdownSegment::getLabel).contains("50–59");
    assertThat(segments).extracting(BreakdownSegment::getLabel).doesNotContain("18–29");
  }

  /** A use case's curated count is used as written, and a variant without one gets a made-up count that holds still. */
  @Test
  void withPlpInTrans_usesCuratedCountsAndOtherwiseMakesOneUpDeterministically() {
    List<CohortVariant> cohort = List.of(cohortVariant("1-1-A-G"), cohortVariant("2-2-C-T"));

    List<FilteredVariant> first =
        MockPhenotypeData.withPlpInTrans(List.of(stats("1-1-A-G", 5), stats("2-2-C-T", 5)), cohort, Map.of("1-1-A-G", 2));
    List<FilteredVariant> again =
        MockPhenotypeData.withPlpInTrans(List.of(stats("1-1-A-G", 5), stats("2-2-C-T", 5)), cohort, Map.of("1-1-A-G", 2));

    assertThat(first.get(0).getClinvarPlpInTrans().orElse(null)).isEqualTo(2);
    assertThat(first.get(1).getClinvarPlpInTrans().orElse(null)).isBetween(0, 3);
    assertThat(again.get(1).getClinvarPlpInTrans()).isEqualTo(first.get(1).getClinvarPlpInTrans());
  }

  /** Only heterozygous carriers can have a P/LP variant in trans, so no count exceeds theirs. */
  @Test
  void withPlpInTrans_neverExceedsTheHeterozygotes() {
    for (int i = 0; i < 200; i++) {
      String vid = "1-" + i + "-A-G";
      FilteredVariant variant =
          MockPhenotypeData.withPlpInTrans(List.of(stats(vid, 1)), List.of(cohortVariant(vid)), Map.of(vid, 9)).get(0);
      assertThat(variant.getClinvarPlpInTrans().orElse(null)).isEqualTo(1);
      FilteredVariant noHets =
          MockPhenotypeData.withPlpInTrans(List.of(stats(vid, 0)), List.of(cohortVariant(vid)), Map.of()).get(0);
      assertThat(noHets.getClinvarPlpInTrans().orElse(null)).isZero();
    }
  }

  /** A variant with no statistics has nothing to say, and stays null. */
  @Test
  void withPlpInTrans_leavesVariantsWithoutStatisticsAlone() {
    FilteredVariant none = new FilteredVariant().variant("1-1-A-G").hasStats(false);

    MockPhenotypeData.withPlpInTrans(List.of(none), List.of(cohortVariant("1-1-A-G")), Map.of("1-1-A-G", 1));

    assertThat(none.getClinvarPlpInTrans().orElse(null)).isNull();
  }

  private static CohortVariant cohortVariant(String vid) {
    return new CohortVariant().variant(vid).annotated(true);
  }

  private static FilteredVariant stats(String vid, int heterozygotes) {
    return new FilteredVariant().variant(vid).hasStats(true).heterozygotes(heterozygotes);
  }

  private static int total(List<BreakdownSegment> segments) {
    return segments.stream().mapToInt(BreakdownSegment::getCount).sum();
  }

}
