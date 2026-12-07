package org.broadinstitute.variantinterpretation.datasource;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import org.broadinstitute.variantinterpretation.model.BreakdownSegment;

/**
 * Stand-in age breakdown for the phenotype-matched participants -- the one part of the
 * phenotype-matched half of the search results that's still made up. (Ancestry and the variants'
 * allele counts are queried now: see AncestryService and MatchedCohortService.)
 *
 * <p>None of this is real. There's no participant-level age data to query yet, so the picked
 * condition's real participant count is split across made-up age groups, in proportions from the
 * design mock-ups. For the demo use cases, curated counts (see PhenotypeFixtures) can stand in
 * for the made-up ones; the colors and percents are still worked out here, the same way.
 */
public final class MockPhenotypeData {

  private record Weight(String label, int weight, String color) {}

  // Proportions from the design mock-ups, as weights. They're rescaled to however many
  // participants the picked condition really matched, so the donut agrees with that count.
  private static final List<Weight> AGE =
      List.of(
          new Weight("18–29", 78, "#B8DCEF"),
          new Weight("30–39", 137, "#8DC6E5"),
          new Weight("40–49", 210, "#5FAEDA"),
          new Weight("50–59", 256, "#3B8FC4"),
          new Weight("60–69", 215, "#2569A0"),
          new Weight("70+", 82, "#17456F"));

  private MockPhenotypeData() {}

  /** Age makeup of the same matched participants, so it sums to {@code participants} too. */
  public static List<BreakdownSegment> ageBreakdown(int participants) {
    return breakdown(AGE, participants);
  }

  /** A use case's own age counts, in the usual group order and colors. */
  public static List<BreakdownSegment> ageBreakdown(List<PhenotypeFixtures.Group> counts, int participants) {
    return breakdown(AGE, counts, participants);
  }

  private static List<BreakdownSegment> breakdown(
      List<Weight> groups, List<PhenotypeFixtures.Group> counts, int participants) {
    Map<String, Integer> byLabel =
        counts.stream().collect(Collectors.toMap(PhenotypeFixtures.Group::label, PhenotypeFixtures.Group::count));
    if (!groups.stream().map(Weight::label).toList().containsAll(byLabel.keySet())) {
      throw new IllegalArgumentException("Unknown breakdown groups in " + byLabel.keySet());
    }
    if (byLabel.values().stream().mapToInt(Integer::intValue).sum() != participants) {
      throw new IllegalArgumentException("Breakdown " + byLabel + " doesn't sum to " + participants);
    }
    List<BreakdownSegment> segments = new ArrayList<>();
    for (Weight group : groups) {
      int count = byLabel.getOrDefault(group.label(), 0);
      if (count > 0) {
        segments.add(segment(group.label(), count, group.color(), participants));
      }
    }
    return segments;
  }

  /**
   * Splits {@code participants} across the weights by largest remainder, so the counts are whole
   * numbers that sum exactly to it -- plain rounding can land one or two off. A group that gets
   * nobody, which small cohorts make likely, is left out rather than listed with a 0.
   */
  private static List<BreakdownSegment> breakdown(List<Weight> weights, int participants) {
    int totalWeight = weights.stream().mapToInt(Weight::weight).sum();
    int[] counts = new int[weights.size()];
    double[] remainders = new double[weights.size()];
    int assigned = 0;
    for (int i = 0; i < weights.size(); i++) {
      double exact = (double) participants * weights.get(i).weight() / totalWeight;
      counts[i] = (int) exact;
      remainders[i] = exact - counts[i];
      assigned += counts[i];
    }
    // Truncating leaves fewer than weights.size() participants unassigned; they go to the largest
    // remainders, with ties broken toward the bigger group.
    List<Integer> byRemainder =
        IntStream.range(0, weights.size())
            .boxed()
            .sorted(
                Comparator.comparingDouble((Integer i) -> -remainders[i])
                    .thenComparingInt(i -> -weights.get(i).weight()))
            .toList();
    for (int k = 0; k < participants - assigned; k++) {
      counts[byRemainder.get(k)]++;
    }

    List<BreakdownSegment> segments = new ArrayList<>();
    for (int i = 0; i < weights.size(); i++) {
      if (counts[i] > 0) {
        Weight weight = weights.get(i);
        segments.add(segment(weight.label(), counts[i], weight.color(), participants));
      }
    }
    return segments;
  }

  // Percent is derived from the count rather than carried alongside it, so the donut and its
  // legend can't disagree.
  static BreakdownSegment segment(String label, int count, String color, int participants) {
    BigDecimal percent =
        BigDecimal.valueOf(100L * count).divide(BigDecimal.valueOf(participants), 1, RoundingMode.HALF_UP);
    return new BreakdownSegment().label(label).count(count).percent(percent).color(color);
  }
}
