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
import java.util.List;
import org.broadinstitute.variantinterpretation.model.AncestryAlleleStats;
import org.broadinstitute.variantinterpretation.model.CohortVariant;
import org.broadinstitute.variantinterpretation.model.FilteredVariant;
import org.junit.jupiter.api.Test;

/**
 * How cohort sizes and carrier counts become per-variant stats, and which variants get none,
 * against a scripted BigQuery. The SQL itself is exercised against the synthetic fixture in the
 * dev dataset -- see data/README.md.
 */
class MatchedCohortServiceTest {

  private static final List<Long> CONCEPTS = List.of(9000040L);

  private static final Field[] COHORT_ROW = {
    Field.of("ancestry", StandardSQLTypeName.STRING), Field.of("participants", StandardSQLTypeName.INT64)
  };
  private static final Field[] CARRIER_ROW = {
    Field.of("vid", StandardSQLTypeName.STRING),
    Field.of("ancestry", StandardSQLTypeName.STRING),
    Field.of("het", StandardSQLTypeName.INT64),
    Field.of("hom", StandardSQLTypeName.INT64)
  };

  private static FieldValueList row(Field[] schema, Object... values) {
    List<FieldValue> cells = new ArrayList<>();
    for (Object value : values) {
      cells.add(FieldValue.of(FieldValue.Attribute.PRIMITIVE, String.valueOf(value)));
    }
    return FieldValueList.of(cells, schema);
  }

  /** A BigQuery answering the service's two queries from fixed rows, told apart by their SQL. */
  private final class Scripted {
    final List<FieldValueList> cohort = new ArrayList<>();
    final List<FieldValueList> carriers = new ArrayList<>();
    final List<QueryJobConfiguration> queries = new ArrayList<>();

    Scripted cohort(String ancestry, int participants) {
      cohort.add(row(COHORT_ROW, ancestry, participants));
      return this;
    }

    Scripted carriers(String vid, String ancestry, int het, int hom) {
      carriers.add(row(CARRIER_ROW, vid, ancestry, het, hom));
      return this;
    }

    MatchedCohortService service() {
      BigQueryService bigQuery = mock(BigQueryService.class);
      when(bigQuery.query(any(), any()))
          .thenAnswer(
              invocation -> {
                QueryJobConfiguration config = invocation.<QueryJobConfiguration.Builder>getArgument(0).build();
                queries.add(config);
                return config.getQuery().contains("UNNEST(@vids)") ? carriers : cohort;
              });
      return new MatchedCohortService(
          bigQuery, new BigQueryProperties("billing", "project", "dataset", "vat", "cdr-project.cdr"));
    }

    List<FilteredVariant> run(CohortVariant... variants) {
      return service().filteredVariants(List.of(variants), CONCEPTS);
    }
  }

  private static CohortVariant variant(String vid, String aouAllAf, int aouAllAc, int aouAllAn) {
    return new CohortVariant()
        .variant(vid)
        .annotated(true)
        .gene("MYH7")
        .aouAllAf(new BigDecimal(aouAllAf))
        .aouAllAc(aouAllAc)
        .aouAllAn(aouAllAn);
  }

  @Test
  void stats_areCountedPerGroupAndSummedForTheCohort() {
    Scripted bigQuery =
        new Scripted()
            .cohort("AFR", 50)
            .cohort("EUR", 100)
            .cohort("UNKNOWN", 10) // what the query calls a blank prediction
            .carriers("1-1-A-G", "EUR", 3, 1)
            .carriers("1-1-A-G", "AFR", 2, 0);

    FilteredVariant stats = bigQuery.run(variant("1-1-A-G", "0.001", 400, 480_000)).get(0);

    assertThat(stats.getHasStats()).isTrue();
    assertThat(stats.getCohortAc().orElseThrow()).isEqualTo(7);
    assertThat(stats.getCohortAn().orElseThrow()).isEqualTo(320);
    assertThat(stats.getHomozygotes().orElseThrow()).isEqualTo(1);
    assertThat(stats.getHeterozygotes().orElseThrow()).isEqualTo(5);
    assertThat(stats.getCohortAf().orElseThrow()).isEqualByComparingTo("0.021875");
    assertThat(stats.getAfRatio().orElseThrow()).isEqualByComparingTo("21.88");
    assertThat(stats.getClinvarPlpInTrans().orElse(null)).isNull();
    assertThat(stats.getGene().orElseThrow()).isEqualTo("MYH7");
    // The usual group order, with the blank-prediction group last under its own name.
    assertThat(stats.getAncestryStats())
        .extracting(AncestryAlleleStats::getAncestry, AncestryAlleleStats::getAc, AncestryAlleleStats::getAn)
        .containsExactly(tuple("EUR", 5, 200), tuple("AFR", 2, 100), tuple("Unknown", 0, 20));
    assertThat(stats.getAncestryStats().get(0).getAf()).isEqualByComparingTo("0.025");
    assertThat(stats.getAncestryStats().get(0).getHomozygotes()).isEqualTo(1);
    assertThat(stats.getAncestryStats().get(0).getHeterozygotes()).isEqualTo(3);
  }

  /** The carriers table only has rows for variants someone carries; nobody carrying one is an AC of 0, not missing data. */
  @Test
  void stats_giveAZeroCountForAVariantWithNoCarriers() {
    Scripted bigQuery = new Scripted().cohort("EUR", 100).carriers("1-1-A-G", "EUR", 1, 0);

    FilteredVariant stats = bigQuery.run(variant("1-1-A-G", "0.001", 400, 480_000), variant("2-2-C-T", "0.001", 400, 480_000)).get(1);

    assertThat(stats.getHasStats()).isTrue();
    assertThat(stats.getCohortAc().orElseThrow()).isZero();
    assertThat(stats.getCohortAn().orElseThrow()).isEqualTo(200);
    assertThat(stats.getAfRatio().orElseThrow()).isEqualByComparingTo("0.00");
    assertThat(stats.getAncestryStats()).extracting(AncestryAlleleStats::getAc).containsExactly(0);
  }

  @Test
  void variantsKeepTheirOrderAndAreQueriedOnceTogether() {
    Scripted bigQuery = new Scripted().cohort("EUR", 100);

    List<FilteredVariant> filtered =
        bigQuery.run(variant("2-2-C-T", "0.001", 400, 480_000), variant("1-1-A-G", "0.001", 400, 480_000));

    assertThat(filtered).extracting(FilteredVariant::getVariant).containsExactly("2-2-C-T", "1-1-A-G");
    assertThat(bigQuery.queries).hasSize(2);
    QueryJobConfiguration carriers = bigQuery.queries.get(1);
    assertThat(carriers.getQuery()).contains("`cdr-project.cdr.variant_carriers`", "`cdr-project.cdr.ancestry_preds`");
    // Sorted, whatever order they were searched in, so the same set is a result-cache hit.
    assertThat(carriers.getNamedParameters().get("vids").getArrayValues())
        .extracting(v -> v.getValue())
        .containsExactly("1-1-A-G", "2-2-C-T");
  }

  /** Males have one copy of the sex chromosomes, so their allele numbers aren't two per participant: not supported yet. */
  @Test
  void sexChromosomes_areMarkedUnsupportedInPlaceAndNotQueried() {
    Scripted bigQuery = new Scripted().cohort("EUR", 100);

    List<FilteredVariant> filtered =
        bigQuery.run(
            variant("1-1-A-G", "0.001", 400, 480_000),
            variant("X-2000-C-T", "0.001", 400, 480_000).gene("DMD"),
            variant("Y-2787412-C-T", "0.001", 400, 480_000).gene("SRY"));

    assertThat(filtered).extracting(FilteredVariant::getVariant).containsExactly("1-1-A-G", "X-2000-C-T", "Y-2787412-C-T");
    assertThat(filtered).extracting(FilteredVariant::getHasStats).containsExactly(true, false, false);
    assertThat(filtered.get(1).getUnsupportedReason().orElse(null)).isEqualTo(FilteredVariant.UnsupportedReasonEnum.CHR_X);
    assertThat(filtered.get(2).getUnsupportedReason().orElse(null)).isEqualTo(FilteredVariant.UnsupportedReasonEnum.CHR_Y);
    assertThat(filtered.get(1).getGene().orElseThrow()).isEqualTo("DMD");
    assertThat(filtered.get(1).getAncestryStats()).isEmpty();
    assertThat(filtered.get(0).getUnsupportedReason().orElse(null)).isNull();
    assertThat(bigQuery.queries.get(1).getNamedParameters().get("vids").getArrayValues())
        .extracting(v -> v.getValue())
        .containsExactly("1-1-A-G");
    // Null but present, so it's in the JSON like the other nullable fields (undefined is omitted).
    assertThat(filtered).allSatisfy(row -> assertThat(row.getUnsupportedReason().isPresent()).isTrue());
  }

  /** Nothing to compare an unannotated variant, or one with no cohort-wide frequency, against. */
  @Test
  void variantsWithNothingToCompareAgainstGetNoStats() {
    Scripted bigQuery = new Scripted().cohort("EUR", 100);
    CohortVariant unannotated = new CohortVariant().variant("3-3-A-G").annotated(false);
    CohortVariant noFrequency = new CohortVariant().variant("4-4-A-G").annotated(true).gene("TTN");

    List<FilteredVariant> filtered = bigQuery.run(unannotated, noFrequency);

    assertThat(filtered).extracting(FilteredVariant::getHasStats).containsExactly(false, false);
    assertThat(filtered.get(0).getGene().orElse(null)).isNull();
    assertThat(filtered.get(1).getGene().orElseThrow()).isEqualTo("TTN");
    assertThat(bigQuery.queries).as("nothing to look up").isEmpty();
  }

  @Test
  void aCohortWithNoGenotypeDataGivesNoStats() {
    Scripted bigQuery = new Scripted();

    List<FilteredVariant> filtered = bigQuery.run(variant("1-1-A-G", "0.001", 400, 480_000));

    assertThat(filtered.get(0).getHasStats()).isFalse();
    assertThat(bigQuery.queries).as("only the cohort query ran").hasSize(1);
  }

  /** The matched cohort is part of All of Us, so counts that don't nest inside the cohort-wide ones can't be right. */
  @Test
  void countsThatDoNotNestInsideTheCohortWideOnesGiveNoStats() {
    Scripted bigQuery = new Scripted().cohort("EUR", 100).carriers("1-1-A-G", "EUR", 5, 0).carriers("2-2-C-T", "EUR", 1, 0);

    List<FilteredVariant> filtered =
        bigQuery.run(
            variant("1-1-A-G", "0.001", 3, 480_000), // five carriers, three cohort-wide
            variant("2-2-C-T", "0.001", 400, 150)); // 200 alleles matched, 150 cohort-wide

    assertThat(filtered).extracting(FilteredVariant::getHasStats).containsExactly(false, false);
  }
}
