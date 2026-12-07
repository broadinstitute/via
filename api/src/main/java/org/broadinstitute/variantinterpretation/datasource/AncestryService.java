package org.broadinstitute.variantinterpretation.datasource;

import static org.broadinstitute.variantinterpretation.datasource.ConditionLookupService.CONCEPT_ANCESTOR;
import static org.broadinstitute.variantinterpretation.datasource.ConditionLookupService.CONDITION_OCCURRENCE;

import com.google.cloud.bigquery.FieldValueList;
import com.google.cloud.bigquery.QueryJobConfiguration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.broadinstitute.variantinterpretation.model.BreakdownSegment;
import org.springframework.stereotype.Service;

/**
 * The ancestry makeup of the participants a condition search matched, from the All of Us
 * ancestry predictions ({@code ancestry_preds}: {@code research_id}, which is the
 * {@code person_id}, and {@code ancestry_pred_other}, a lowercase group).
 *
 * <p>The matched participants are the same ones {@link ConditionLookupService} counts: any of the
 * concepts or their descendants, each person once. A matched participant with no prediction is
 * counted as {@value #UNKNOWN} rather than dropped, so the segments always sum to the matched
 * count and agree with the participant count shown beside them.
 */
@Service
public class AncestryService {

  /** Fixed CDR table name; only the dataset varies. See BigQueryProperties#cdrTable(String). */
  public static final String ANCESTRY_PREDS = "ancestry_preds";

  static final String UNKNOWN = "Unknown";

  // The groups in the order the breakdown lists them, with their colors. A group nobody in the
  // matched set belongs to is left out; one the table has that isn't listed here comes after
  // these, in grey, under its own label, so a new group in the data shows up rather than vanishing.
  private static final Map<String, String> COLORS = new LinkedHashMap<>();

  static {
    COLORS.put("EUR", "#F9C854");
    COLORS.put("AFR", "#2078B4");
    COLORS.put("AMR", "#6DACE4");
    COLORS.put("OTH", "#B3AEAD");
    COLORS.put("EAS", "#A27BD7");
    COLORS.put("SAS", "#8CCA90");
    COLORS.put("MID", "#CB2D4C");
  }

  private static final String FALLBACK_COLOR = "#8A8584";
  private static final String UNKNOWN_COLOR = "#E3E0DF";

  /**
   * Matched participants by ancestry group. Matching is as in ConditionLookupService's overlap
   * query (descendant expansion through concept_ancestor, OR across the concepts), but each
   * person is only needed once, so there's no per-concept array. LEFT JOIN so someone with no
   * prediction still comes back, as a null group. Grouping happens in BigQuery; person ids never
   * leave it.
   */
  private static final String ANCESTRY_COUNTS_SQL =
      """
      WITH %s
      SELECT UPPER(TRIM(a.ancestry_pred_other)) AS ancestry,
             COUNT(DISTINCT m.person_id) AS participants
      FROM matched m
      LEFT JOIN %s a ON a.research_id = m.person_id
      GROUP BY ancestry
      """;

  /**
   * A CTE named {@code matched}: the participants with any of {@code @conceptIds} or a descendant,
   * each once. Shared with the matched-cohort allele counts, so everything about a search's
   * cohort is computed over the same people.
   */
  static String matchedCte(BigQueryProperties properties) {
    return """
        matched AS (
            SELECT DISTINCT co.person_id
            FROM %s co
            JOIN %s ca ON ca.descendant_concept_id = co.condition_concept_id
            WHERE ca.ancestor_concept_id IN UNNEST(@conceptIds)
        )"""
        .formatted(
            properties.cdrTableRef(CONDITION_OCCURRENCE), properties.cdrTableRef(CONCEPT_ANCESTOR));
  }

  /** Where a group sorts: the usual groups in their usual order, others by name, Unknown last. */
  static Comparator<String> groupOrder() {
    List<String> usual = List.copyOf(COLORS.keySet());
    return Comparator.<String>comparingInt(
            label -> label.equals(UNKNOWN) ? Integer.MAX_VALUE : usual.contains(label) ? usual.indexOf(label) : usual.size())
        .thenComparing(Comparator.naturalOrder());
  }

  private final BigQueryService bigQuery;
  private final BigQueryProperties properties;

  public AncestryService(BigQueryService bigQuery, BigQueryProperties properties) {
    this.bigQuery = bigQuery;
    this.properties = properties;
  }

  /** A group's display color; shared with the generated stand-in data so the two look alike. */
  public static String color(String label) {
    return COLORS.getOrDefault(label, FALLBACK_COLOR);
  }

  /**
   * The ancestry breakdown of the participants matching any of {@code conceptIds}, which must be
   * ones the condition search resolved. Empty when none of them matched anyone.
   */
  public List<BreakdownSegment> breakdown(List<Long> conceptIds) {
    if (conceptIds.isEmpty()) {
      return List.of();
    }
    var query =
        QueryJobConfiguration.newBuilder(
                ANCESTRY_COUNTS_SQL.formatted(matchedCte(properties), properties.cdrTableRef(ANCESTRY_PREDS)))
            .addNamedParameter("conceptIds", ConditionLookupService.conceptIdsParameter(conceptIds));
    Map<String, Integer> counts = new LinkedHashMap<>();
    for (FieldValueList row : bigQuery.query(query, "Ancestry breakdown")) {
      String label = row.get("ancestry").isNull() ? "" : row.get("ancestry").getStringValue();
      counts.merge(label.isBlank() ? UNKNOWN : label, (int) row.get("participants").getLongValue(), Integer::sum);
    }
    return segments(counts);
  }

  /** Known groups in their usual order, then any others by name, then Unknown; percent of the total. */
  static List<BreakdownSegment> segments(Map<String, Integer> counts) {
    int total = counts.values().stream().mapToInt(Integer::intValue).sum();
    List<String> order = new ArrayList<>(COLORS.keySet());
    counts.keySet().stream().filter(l -> !COLORS.containsKey(l) && !l.equals(UNKNOWN)).sorted().forEach(order::add);
    order.add(UNKNOWN);

    List<BreakdownSegment> segments = new ArrayList<>();
    for (String label : order) {
      int count = counts.getOrDefault(label, 0);
      if (count > 0) {
        segments.add(
            MockPhenotypeData.segment(label, count, label.equals(UNKNOWN) ? UNKNOWN_COLOR : color(label), total));
      }
    }
    return segments;
  }
}
