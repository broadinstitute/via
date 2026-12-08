package org.broadinstitute.variantinterpretation.datasource;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import org.broadinstitute.variantinterpretation.model.BreakdownSegment;
import org.broadinstitute.variantinterpretation.model.CohortVariant;
import org.broadinstitute.variantinterpretation.model.FilteredVariant;

/**
 * Stand-ins for the phenotype-matched participants' age breakdown and each variant's P/LP in
 * trans count -- the parts of the phenotype-matched half of the search results that are still
 * made up. (Ancestry and the variants' allele counts are queried now: see AncestryService and
 * MatchedCohortService.)
 *
 * <p>None of this is real. There's no participant-level age data to query yet, so the picked
 * condition's real participant count is split across made-up age groups, in proportions from the
 * design mock-ups. For the demo use cases, curated counts (see PhenotypeFixtures) can stand in
 * for the made-up ones; the percents are still worked out here, the same way.
 */
public final class MockPhenotypeData {

  private record Weight(String label, int weight) {}

  // Proportions from the design mock-ups, as weights. They're rescaled to however many
  // participants the picked condition really matched, so the donut agrees with that count.
  private static final List<Weight> AGE =
      List.of(
          new Weight("18–29", 78),
          new Weight("30–39", 137),
          new Weight("40–49", 210),
          new Weight("50–59", 256),
          new Weight("60–69", 215),
          new Weight("70+", 82));

  private MockPhenotypeData() {}

  /**
   * The filtered variants with a made-up P/LP in trans count on each one that has statistics. Only
   * heterozygous carriers can have one, so it never exceeds their number. A demo use case's
   * curated count (see PhenotypeFixtures) wins; any other variant gets a count drawn from a
   * generator seeded by the variant itself, so it doesn't change between searches.
   */
  public static List<FilteredVariant> withPlpInTrans(
      List<FilteredVariant> filtered, List<CohortVariant> cohortVariants, Map<String, Integer> curated) {
    Map<String, CohortVariant> byVariant =
        cohortVariants.stream().collect(Collectors.toMap(CohortVariant::getVariant, Function.identity(), (a, b) -> a));
    for (FilteredVariant variant : filtered) {
      Integer heterozygotes = variant.getHeterozygotes().orElse(null);
      if (!Boolean.TRUE.equals(variant.getHasStats()) || heterozygotes == null) {
        continue;
      }
      CohortVariant cohortVariant = byVariant.get(variant.getVariant());
      int count =
          curated.containsKey(variant.getVariant())
              ? Math.min(curated.get(variant.getVariant()), heterozygotes)
              : plpInTrans(
                  random(variant.getVariant()), heterozygotes, cohortVariant != null && isPathogenic(cohortVariant));
      variant.clinvarPlpInTrans(count);
    }
    return filtered;
  }

  private static Random random(String variant) {
    long seed = variant.hashCode() * 0x9E3779B97F4A7C15L;
    seed = (seed ^ (seed >>> 30)) * 0xBF58476D1CE4E5B9L;
    return new Random(seed ^ (seed >>> 27));
  }

  // Participants carrying a ClinVar P/LP variant on the other allele. Only het carriers can have
  // one, and a variant that's itself P/LP is likelier to turn up as half of a compound het.
  private static int plpInTrans(Random random, int heterozygotes, boolean pathogenic) {
    if (heterozygotes == 0 || random.nextInt(pathogenic ? 2 : 3) != 0) {
      return 0;
    }
    return 1 + random.nextInt(Math.min(heterozygotes, 3));
  }

  private static boolean isPathogenic(CohortVariant cohortVariant) {
    CohortVariant.ClinvarSignificanceEnum significance = cohortVariant.getClinvarSignificance().orElse(null);
    return significance == CohortVariant.ClinvarSignificanceEnum.PATHOGENIC
        || significance == CohortVariant.ClinvarSignificanceEnum.LIKELY_PATHOGENIC;
  }

  /** Age makeup of the same matched participants, so it sums to {@code participants} too. */
  public static List<BreakdownSegment> ageBreakdown(int participants) {
    return breakdown(AGE, participants);
  }

  /** A use case's own age counts, in the usual group order. */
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
        segments.add(segment(group.label(), count, participants));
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
        segments.add(segment(weight.label(), counts[i], participants));
      }
    }
    return segments;
  }

  // Percent is derived from the count rather than carried alongside it, so the donut and its
  // legend can't disagree.
  static BreakdownSegment segment(String label, int count, int participants) {
    BigDecimal percent =
        BigDecimal.valueOf(100L * count).divide(BigDecimal.valueOf(participants), 1, RoundingMode.HALF_UP);
    return new BreakdownSegment().label(label).count(count).percent(percent);
  }
}
