package org.broadinstitute.variantinterpretation.datasource;

import com.google.cloud.bigquery.FieldValueList;
import com.google.cloud.bigquery.QueryJobConfiguration;
import com.google.cloud.bigquery.QueryParameterValue;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.broadinstitute.variantinterpretation.model.AncestryAlleleStats;
import org.broadinstitute.variantinterpretation.model.CohortVariant;
import org.broadinstitute.variantinterpretation.model.FilteredVariant;
import org.broadinstitute.variantinterpretation.util.VariantIds;
import org.springframework.stereotype.Service;

/**
 * Allele counts among the participants a condition search matched, in total and by ancestry
 * group: the phenotype-matched half of the variants table.
 *
 * <p>Two queries per search, both over the same matched participants as the participant count and
 * the ancestry breakdown ({@link AncestryService#matchedCte}):
 *
 * <ol>
 *   <li><b>Who's in the cohort.</b> The matched participants who have genotype data, by ancestry
 *       group. "Has genotype data" is "has an {@code ancestry_preds} row", a stand-in until
 *       there's something more direct: predictions exist for participants with genomes. The rest
 *       -- the breakdown's Unknown group -- take no part here.
 *   <li><b>Who carries what.</b> {@code variant_carriers} lists, per variant, the participants
 *       who are heterozygous and homozygous for it. Joined to the cohort and grouped.
 * </ol>
 *
 * <p>The carriers table has carriers only, no reference calls, so AN isn't in it. It's worked out
 * from the cohort instead, as two alleles per participant. That assumes everyone is called at
 * every site, so it can run a little high next to the VAT's own AN, which knows about missing
 * calls. Settle on something better when the real data allows it; {@link #withStats} is the only
 * place that decides.
 *
 * <p>Sex chromosomes aren't supported yet: males have one copy of chrX and chrY, so their AN
 * can't be two per participant, and the carriers table's hemizygous ids aren't read. Those
 * variants come back as {@code CHR_X} and {@code CHR_Y} without stats.
 */
@Service
public class MatchedCohortService {

  public static final String VARIANT_CARRIERS = "variant_carriers";

  /** The matched participants with genotype data, by group. */
  private static final String COHORT_SQL =
      """
      WITH %s
      SELECT IFNULL(NULLIF(UPPER(TRIM(a.ancestry_pred_other)), ''), 'UNKNOWN') AS ancestry,
             COUNT(DISTINCT m.person_id) AS participants
      FROM matched m
      JOIN %s a ON a.research_id = m.person_id
      GROUP BY ancestry
      """;

  /**
   * Carriers of the searched variants among the cohort, by zygosity and group. The ids are
   * unnested and matched inside BigQuery, so they never leave it; filtering on vid first keeps
   * that to the few variants asked about.
   */
  private static final String CARRIERS_SQL =
      """
      WITH %s,
      cohort AS (
          SELECT m.person_id,
                 IFNULL(NULLIF(UPPER(TRIM(a.ancestry_pred_other)), ''), 'UNKNOWN') AS ancestry
          FROM matched m
          JOIN %s a ON a.research_id = m.person_id
      ),
      carriers AS (
          SELECT vid, 'het' AS zygosity, person_id FROM %s, UNNEST(het_ids) AS person_id WHERE vid IN UNNEST(@vids)
          UNION ALL
          SELECT vid, 'hom', person_id FROM %s, UNNEST(hom_ids) AS person_id WHERE vid IN UNNEST(@vids)
      )
      SELECT c.vid,
             k.ancestry,
             COUNTIF(c.zygosity = 'het') AS het,
             COUNTIF(c.zygosity = 'hom') AS hom
      FROM carriers c
      JOIN cohort k ON k.person_id = c.person_id
      GROUP BY c.vid, k.ancestry
      """;

  private record Carriers(int het, int hom) {}

  private final BigQueryService bigQuery;
  private final BigQueryProperties properties;

  public MatchedCohortService(BigQueryService bigQuery, BigQueryProperties properties) {
    this.bigQuery = bigQuery;
    this.properties = properties;
  }

  /**
   * One FilteredVariant per CohortVariant, in the same order, so the two tables line up row for
   * row. A variant gets stats unless it:
   *
   * <ul>
   *   <li>isn't annotated, or has no cohort-wide All of Us frequency -- the matched numbers
   *       would have nothing to be compared with;
   *   <li>is on chromosome X or Y, which aren't supported ({@code CHR_X}, {@code CHR_Y});
   *   <li>comes out with more alleles than All of Us has cohort-wide, which can't be: the matched
   *       cohort is part of it, and the UI refuses to compare counts that don't nest; or
   *   <li>has nobody matched with genotype data to count.
   * </ul>
   *
   * <p>A variant nobody in the cohort carries, or with no carriers row at all, does get stats:
   * an AC of zero over a real AN.
   */
  public List<FilteredVariant> filteredVariants(List<CohortVariant> cohortVariants, List<Long> conceptIds) {
    List<String> queryable =
        cohortVariants.stream().filter(MatchedCohortService::canHaveStats).map(CohortVariant::getVariant).toList();
    Map<String, Integer> cohort = queryable.isEmpty() ? Map.of() : cohort(conceptIds);
    Map<String, Map<String, Carriers>> carriers = cohort.isEmpty() ? Map.of() : carriers(conceptIds, queryable);

    List<FilteredVariant> filtered = new ArrayList<>();
    for (CohortVariant cohortVariant : cohortVariants) {
      String variant = cohortVariant.getVariant();
      if (VariantIds.isChrX(variant)) {
        filtered.add(withoutStats(cohortVariant).unsupportedReason(FilteredVariant.UnsupportedReasonEnum.CHR_X));
      } else if (VariantIds.isChrY(variant)) {
        filtered.add(withoutStats(cohortVariant).unsupportedReason(FilteredVariant.UnsupportedReasonEnum.CHR_Y));
      } else if (!canHaveStats(cohortVariant) || cohort.isEmpty()) {
        filtered.add(withoutStats(cohortVariant));
      } else {
        filtered.add(withStats(cohortVariant, cohort, carriers.getOrDefault(variant, Map.of())));
      }
    }
    return filtered;
  }

  private static boolean canHaveStats(CohortVariant cohortVariant) {
    BigDecimal aouAllAf = cohortVariant.getAouAllAf().orElse(null);
    return Boolean.TRUE.equals(cohortVariant.getAnnotated())
        && !VariantIds.isChrX(cohortVariant.getVariant())
        && !VariantIds.isChrY(cohortVariant.getVariant())
        && aouAllAf != null
        && aouAllAf.signum() > 0;
  }

  /** Group label to how many matched participants with genotype data are in it, in the usual group order. */
  private Map<String, Integer> cohort(List<Long> conceptIds) {
    var query =
        QueryJobConfiguration.newBuilder(
                COHORT_SQL.formatted(
                    AncestryService.matchedCte(properties), properties.cdrTableRef(AncestryService.ANCESTRY_PREDS)))
            .addNamedParameter("conceptIds", ConditionLookupService.conceptIdsParameter(conceptIds));
    Map<String, Integer> groups = new TreeMap<>(AncestryService.groupOrder());
    for (FieldValueList row : bigQuery.query(query, "Matched cohort")) {
      groups.merge(groupLabel(row.get("ancestry").getStringValue()), (int) row.get("participants").getLongValue(), Integer::sum);
    }
    return groups;
  }

  private Map<String, Map<String, Carriers>> carriers(List<Long> conceptIds, List<String> vids) {
    String carrierTable = properties.cdrTableRef(VARIANT_CARRIERS);
    var query =
        QueryJobConfiguration.newBuilder(
                CARRIERS_SQL.formatted(
                    AncestryService.matchedCte(properties),
                    properties.cdrTableRef(AncestryService.ANCESTRY_PREDS),
                    carrierTable,
                    carrierTable))
            .addNamedParameter("conceptIds", ConditionLookupService.conceptIdsParameter(conceptIds))
            // Sorted, so the same set in another order is a result-cache hit.
            .addNamedParameter("vids", QueryParameterValue.array(vids.stream().sorted().toArray(String[]::new), String.class));
    Map<String, Map<String, Carriers>> byVariant = new HashMap<>();
    for (FieldValueList row : bigQuery.query(query, "Matched cohort carriers")) {
      byVariant
          .computeIfAbsent(row.get("vid").getStringValue(), vid -> new HashMap<>())
          .merge(
              groupLabel(row.get("ancestry").getStringValue()),
              new Carriers((int) row.get("het").getLongValue(), (int) row.get("hom").getLongValue()),
              (a, b) -> new Carriers(a.het() + b.het(), a.hom() + b.hom()));
    }
    return byVariant;
  }

  /** The query's own UNKNOWN, as the breakdown spells it. */
  private static String groupLabel(String label) {
    return label.equals("UNKNOWN") ? AncestryService.UNKNOWN : label;
  }

  private static FilteredVariant withStats(
      CohortVariant cohortVariant, Map<String, Integer> cohort, Map<String, Carriers> carriers) {
    List<AncestryAlleleStats> byAncestry = new ArrayList<>();
    int ac = 0;
    int an = 0;
    int homozygotes = 0;
    int heterozygotes = 0;
    for (Map.Entry<String, Integer> group : cohort.entrySet()) {
      Carriers c = carriers.getOrDefault(group.getKey(), new Carriers(0, 0));
      int groupAn = 2 * group.getValue();
      int groupAc = c.het() + 2 * c.hom();
      byAncestry.add(
          new AncestryAlleleStats()
              .ancestry(group.getKey())
              .ac(groupAc)
              .an(groupAn)
              .af(frequency(groupAc, groupAn).setScale(6, RoundingMode.HALF_UP))
              .homozygotes(c.hom())
              .heterozygotes(c.het()));
      ac += groupAc;
      an += groupAn;
      homozygotes += c.hom();
      heterozygotes += c.het();
    }

    // The matched cohort is part of All of Us, so it can't hold more alleles of either kind than
    // the variant table counts cohort-wide.
    Integer aouAllAc = cohortVariant.getAouAllAc().orElse(null);
    Integer aouAllAn = cohortVariant.getAouAllAn().orElse(null);
    if ((aouAllAn != null && aouAllAn < an) || (aouAllAc != null && aouAllAc < ac)) {
      return withoutStats(cohortVariant);
    }

    // Decimal, not double, so a ratio that lands exactly on a rounding boundary rounds the way it reads.
    BigDecimal cohortAf = frequency(ac, an);
    BigDecimal aouAllAf = cohortVariant.getAouAllAf().orElseThrow();
    return new FilteredVariant()
        .variant(cohortVariant.getVariant())
        .gene(cohortVariant.getGene().orElse(null))
        .consequence(cohortVariant.getConsequence().orElse(null))
        .hasStats(true)
        .cohortAc(ac)
        .cohortAn(an)
        .cohortAf(cohortAf.setScale(6, RoundingMode.HALF_UP))
        .homozygotes(homozygotes)
        .heterozygotes(heterozygotes)
        .clinvarPlpInTrans(null)
        .afRatio(cohortAf.divide(aouAllAf, 2, RoundingMode.HALF_UP))
        .ancestryStats(byAncestry)
        .unsupportedReason(null);
  }

  /** ac / an, to more places than anything shows, so rounding it later doesn't compound. */
  private static BigDecimal frequency(int ac, int an) {
    return BigDecimal.valueOf(ac).divide(BigDecimal.valueOf(an), 12, RoundingMode.HALF_UP);
  }

  /** What's known about the variant without stats: its gene and consequence, if it's annotated. */
  private static FilteredVariant withoutStats(CohortVariant cohortVariant) {
    boolean annotated = Boolean.TRUE.equals(cohortVariant.getAnnotated());
    return new FilteredVariant()
        .variant(cohortVariant.getVariant())
        .gene(annotated ? cohortVariant.getGene().orElse(null) : null)
        .consequence(annotated ? cohortVariant.getConsequence().orElse(null) : null)
        .hasStats(false)
        .cohortAc(null)
        .cohortAn(null)
        .cohortAf(null)
        .homozygotes(null)
        .heterozygotes(null)
        .clinvarPlpInTrans(null)
        .afRatio(null)
        .ancestryStats(List.of())
        .unsupportedReason(null);
  }
}
