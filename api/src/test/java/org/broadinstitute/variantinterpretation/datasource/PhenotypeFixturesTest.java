package org.broadinstitute.variantinterpretation.datasource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import java.util.List;
import java.util.Map;
import org.broadinstitute.variantinterpretation.model.BreakdownSegment;
import org.junit.jupiter.api.Test;

class PhenotypeFixturesTest {

  private static final PhenotypeFixtures.UseCase USE_CASE =
      new PhenotypeFixtures.UseCase(
          9000040L,
          10,
          List.of(new PhenotypeFixtures.Group("70+", 4), new PhenotypeFixtures.Group("18–29", 6)));

  /** The generated fixture that ships in the jar parses, and every use case in it adds up. */
  @Test
  void bundledFixture_loadsAndEveryUseCaseAddsUp() {
    PhenotypeFixtures fixtures = new PhenotypeFixtures();

    for (long conceptId : List.of(9000010L, 9000040L, 9000050L, 9000060L)) {
      assertThat(fixtures.forCondition(conceptId, participantsFor(conceptId))).isPresent();
    }
    PhenotypeFixtures.UseCase fh = fixtures.forCondition(9000050L, 391).orElseThrow();
    assertThat(fh.age().stream().mapToInt(PhenotypeFixtures.Group::count).sum()).isEqualTo(391);
  }

  @Test
  void forCondition_skipsAConditionWithNoUseCase() {
    assertThat(new PhenotypeFixtures(List.of(USE_CASE)).forCondition(9000030L, 1200)).isEmpty();
  }

  /** A use case describes one condition's participants, so it applies to a search for that condition alone. */
  @Test
  void forConditions_appliesToExactlyOneResolvedCondition() {
    PhenotypeFixtures fixtures = new PhenotypeFixtures(List.of(USE_CASE));

    assertThat(fixtures.forConditions(List.of(9000040L), 10)).isPresent();
    // The union of two conditions isn't the use case's cohort, even when one of them is its condition.
    assertThat(fixtures.forConditions(List.of(9000040L, 9000030L), 10)).isEmpty();
    assertThat(fixtures.forConditions(List.of(9000040L, 9000030L), 20)).isEmpty();
    assertThat(fixtures.forConditions(List.of(), 10)).isEmpty();
  }

  /** Written for a different count than the tables return: its numbers wouldn't add up, so skip it. */
  @Test
  void forCondition_skipsAUseCaseWrittenForADifferentParticipantCount() {
    assertThat(new PhenotypeFixtures(List.of(USE_CASE)).forCondition(9000040L, 11)).isEmpty();
  }

  /** Curated counts keep the usual group order and colors, whatever order they're written in. */
  @Test
  void curatedBreakdowns_useTheUsualOrderAndColors() {
    assertThat(MockPhenotypeData.ageBreakdown(USE_CASE.age(), 10))
        .extracting(BreakdownSegment::getLabel, BreakdownSegment::getCount, BreakdownSegment::getColor)
        .containsExactly(tuple("18–29", 6, "#B8DCEF"), tuple("70+", 4, "#17456F"));
  }

  @Test
  void curatedBreakdowns_mustSumToTheParticipantCount() {
    assertThatThrownBy(() -> MockPhenotypeData.ageBreakdown(USE_CASE.age(), 11))
        .isInstanceOf(IllegalArgumentException.class);
  }

  private static int participantsFor(long conceptId) {
    return Map.of(9000010L, 214, 9000040L, 214, 9000050L, 391, 9000060L, 131).get(conceptId);
  }
}
