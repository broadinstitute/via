package org.broadinstitute.variantinterpretation.datasource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.util.List;
import org.broadinstitute.variantinterpretation.model.BreakdownSegment;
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

  private static int total(List<BreakdownSegment> segments) {
    return segments.stream().mapToInt(BreakdownSegment::getCount).sum();
  }

}
