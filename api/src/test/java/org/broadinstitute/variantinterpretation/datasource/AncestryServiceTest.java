package org.broadinstitute.variantinterpretation.datasource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.google.cloud.bigquery.Field;
import com.google.cloud.bigquery.FieldValue;
import com.google.cloud.bigquery.FieldValueList;
import com.google.cloud.bigquery.QueryJobConfiguration;
import com.google.cloud.bigquery.StandardSQLTypeName;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.broadinstitute.variantinterpretation.model.BreakdownSegment;
import org.junit.jupiter.api.Test;

/**
 * How ancestry counts become segments, and how the query is put together, against a scripted
 * BigQuery. The SQL itself is exercised against the synthetic fixture in the dev dataset -- see
 * data/README.md.
 */
class AncestryServiceTest {

  private static final Field[] ROW = {
    Field.of("ancestry", StandardSQLTypeName.STRING), Field.of("participants", StandardSQLTypeName.INT64)
  };

  private static FieldValueList row(String ancestry, long participants) {
    return FieldValueList.of(
        new ArrayList<>(
            List.of(
                FieldValue.of(FieldValue.Attribute.PRIMITIVE, ancestry),
                FieldValue.of(FieldValue.Attribute.PRIMITIVE, String.valueOf(participants)))),
        ROW);
  }

  private final List<QueryJobConfiguration> queries = new ArrayList<>();

  private AncestryService serviceReturning(FieldValueList... rows) {
    BigQueryService bigQuery = mock(BigQueryService.class);
    when(bigQuery.query(any(), any()))
        .thenAnswer(
            invocation -> {
              queries.add(invocation.<QueryJobConfiguration.Builder>getArgument(0).build());
              return List.of(rows);
            });
    return new AncestryService(
        bigQuery, new BigQueryProperties("billing", "project", "dataset", "vat", "cdr-project.cdr"));
  }

  @Test
  void breakdown_listsGroupsInTheUsualOrderWithUnknownLast() {
    AncestryService service =
        serviceReturning(row("MID", 3), row(null, 10), row("AFR", 61), row("EUR", 180), row("OTH", 24));

    List<BreakdownSegment> segments = service.breakdown(List.of(9000040L));

    assertThat(segments)
        .extracting(BreakdownSegment::getLabel, BreakdownSegment::getCount)
        .containsExactly(tuple("EUR", 180), tuple("AFR", 61), tuple("OTH", 24), tuple("MID", 3), tuple("Unknown", 10));
    assertThat(segments.stream().mapToInt(BreakdownSegment::getCount).sum()).isEqualTo(278);
    assertThat(segments.get(0).getColor()).isEqualTo(AncestryService.color("EUR"));
  }

  /** Percent is of everyone matched, unknowns included, so the segments account for the whole cohort. */
  @Test
  void breakdown_takesPercentOfTheWholeMatchedCohort() {
    List<BreakdownSegment> segments = serviceReturning(row("EUR", 3), row(null, 1)).breakdown(List.of(1L));

    assertThat(segments).extracting(BreakdownSegment::getPercent).containsExactly(new BigDecimal("75.0"), new BigDecimal("25.0"));
  }

  @Test
  void breakdown_countsBlankAndMissingGroupsAsUnknown() {
    List<BreakdownSegment> segments = serviceReturning(row("", 2), row(null, 3)).breakdown(List.of(1L));

    assertThat(segments).extracting(BreakdownSegment::getLabel, BreakdownSegment::getCount).containsExactly(tuple("Unknown", 5));
  }

  /** A group the table has that we don't know about still shows up, rather than silently vanishing. */
  @Test
  void breakdown_keepsAnUnexpectedGroupUnderItsOwnLabel() {
    List<BreakdownSegment> segments = serviceReturning(row("EUR", 5), row("ZZZ", 2), row(null, 1)).breakdown(List.of(1L));

    assertThat(segments).extracting(BreakdownSegment::getLabel).containsExactly("EUR", "ZZZ", "Unknown");
  }

  @Test
  void breakdown_asksAboutTheConceptsSortedAndAgainstTheAncestryTable() {
    serviceReturning(row("EUR", 1)).breakdown(List.of(9000060L, 9000040L));

    QueryJobConfiguration query = queries.get(0);
    assertThat(query.getQuery()).contains("`cdr-project.cdr.ancestry_preds`", "a.research_id = m.person_id");
    assertThat(query.getNamedParameters().get("conceptIds").getArrayValues())
        .extracting(v -> v.getValue())
        .containsExactly("9000040", "9000060");
  }

  @Test
  void breakdown_runsNoQueryWithoutConcepts() {
    assertThat(serviceReturning().breakdown(List.of())).isEmpty();
    assertThat(queries).isEmpty();
  }

  @Test
  void segments_areEmptyWhenNobodyMatched() {
    assertThat(AncestryService.segments(new LinkedHashMap<String, Integer>(Map.of()))).isEmpty();
  }
}
