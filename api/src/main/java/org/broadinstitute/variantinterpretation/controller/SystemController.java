package org.broadinstitute.variantinterpretation.controller;

import com.google.cloud.bigquery.TableId;
import java.util.ArrayList;
import java.util.List;

import org.broadinstitute.variantinterpretation.datasource.BigQueryProperties;
import org.broadinstitute.variantinterpretation.datasource.BigQueryService;
import org.broadinstitute.variantinterpretation.datasource.AncestryService;
import org.broadinstitute.variantinterpretation.datasource.ConditionLookupService;
import org.broadinstitute.variantinterpretation.datasource.DataSourceCatalog;
import org.broadinstitute.variantinterpretation.datasource.MatchedCohortService;
import org.broadinstitute.variantinterpretation.datasource.QueryUsageMeter;
import org.broadinstitute.variantinterpretation.api.SystemApi;
import org.broadinstitute.variantinterpretation.model.BigQueryStatus;
import org.broadinstitute.variantinterpretation.model.DataSourceVersion;
import org.broadinstitute.variantinterpretation.model.QueryUsage;
import org.broadinstitute.variantinterpretation.model.TableStatus;
import org.broadinstitute.variantinterpretation.ontology.HpoLookupService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class SystemController implements SystemApi {

  private final BigQueryService bigQuery;
  private final BigQueryProperties properties;
  private final QueryUsageMeter usage;
  private final HpoLookupService hpo;
  private final DataSourceCatalog dataSources;

  public SystemController(BigQueryService bigQuery, BigQueryProperties properties, QueryUsageMeter usage, HpoLookupService hpo, DataSourceCatalog dataSources) {
    this.bigQuery = bigQuery;
    this.properties = properties;
    this.usage = usage;
    this.hpo = hpo;
    this.dataSources = dataSources;
  }

  /** What this instance has spent on BigQuery since it started; see QueryUsageMeter. */
  @Override
  public ResponseEntity<QueryUsage> queryUsage() {
    return ResponseEntity.ok(usage.snapshot());
  }

  /**
   * Checks that VIA can access all BigQuery tables.
   */
  @Override
  public ResponseEntity<BigQueryStatus> bigQueryStatus() {
    List<TableId> tables = new ArrayList<>();
    tables.add(properties.vatTable());
    ConditionLookupService.CDR_TABLES.forEach(t -> tables.add(properties.cdrTable(t)));
    tables.add(properties.cdrTable(AncestryService.ANCESTRY_PREDS));
    tables.add(properties.cdrTable(MatchedCohortService.VARIANT_CARRIERS));

    List<TableStatus> statuses = tables.stream().map(bigQuery::checkAccess).toList();
    return ResponseEntity.ok(
        new BigQueryStatus()
            .tables(statuses)
            .accessible(statuses.stream().allMatch(TableStatus::getAccessible)));
  }

  /** The versions configured for this VAT and CDR (see DataSourceCatalog), plus the bundled HPO. */
  @Override
  public ResponseEntity<List<DataSourceVersion>> dataSourceVersions() {
    List<DataSourceVersion> sources = new ArrayList<>(dataSources.versions());
    // The one source that ships inside VIA, so its version is read from the file itself.
    sources.add(
        source("HPO", hpo.release(), "Phenotype terms that picked conditions are matched to", "https://hpo.jax.org/"));
    return ResponseEntity.ok(sources);
  }

  private static DataSourceVersion source(String name, String version, String description, String url) {
    return new DataSourceVersion().name(name).version(version).description(description).url(url);
  }
}
