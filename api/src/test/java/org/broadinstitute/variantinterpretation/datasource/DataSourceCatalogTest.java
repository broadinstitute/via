package org.broadinstitute.variantinterpretation.datasource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.broadinstitute.variantinterpretation.model.DataSourceVersion;
import org.junit.jupiter.api.Test;

class DataSourceCatalogTest {

  private static final String YAML =
      """
      sources:
        - name: All of Us
          description: The cohort
          url: https://example.org/aou
          dependsOn: cdr
          versions:
            "C1": "CDRv1"
            "C2": "CDRv2"
        - name: gnomAD
          description: Frequencies
          dependsOn: vat
          versions:
            "v1": "3.0"
            "v2": "3.1"
      """;

  private static List<DataSourceVersion> versions(String yaml, String vat, String cdrDataset) {
    return new DataSourceCatalog(
            new ByteArrayInputStream(yaml.getBytes(StandardCharsets.UTF_8)), vat, cdrDataset)
        .versions();
  }

  @Test
  void picksEachSourcesVersionFromTheSettingItDependsOn() {
    assertThat(versions(YAML, "v2", "C1"))
        .extracting(DataSourceVersion::getName, DataSourceVersion::getVersion)
        .containsExactly(tuple("All of Us", "CDRv1"), tuple("gnomAD", "3.1"));
    assertThat(versions(YAML, "v1", "C2"))
        .extracting(DataSourceVersion::getVersion)
        .containsExactly("CDRv2", "3.0");
  }

  @Test
  void carriesDescriptionAndUrl() {
    DataSourceVersion aou = versions(YAML, "v1", "C1").get(0);

    assertThat(aou.getDescription().orElse(null)).isEqualTo("The cohort");
    assertThat(aou.getUrl().orElse(null)).isEqualTo("https://example.org/aou");
  }

  @Test
  void reportsWhichSettingEachSourceDependsOn() {
    assertThat(versions(YAML, "v1", "C1"))
        .extracting(DataSourceVersion::getName, s -> s.getDependsOn().get())
        .containsExactly(
            tuple("All of Us", DataSourceVersion.DependsOnEnum.CDR),
            tuple("gnomAD", DataSourceVersion.DependsOnEnum.VAT));
  }

  /** The value is reported even when the source has no version for it, so it can be shown as unrecognized. */
  @Test
  void reportsTheVatOrCdrValueInUse_evenWhenUnlisted() {
    assertThat(versions(YAML, "v9", "C1"))
        .extracting(DataSourceVersion::getName, s -> s.getDependsOnValue().get())
        .containsExactly(tuple("All of Us", "C1"), tuple("gnomAD", "v9"));
  }

  @Test
  void reportsUnknown_forAVatOrCdrNotInTheFile() {
    assertThat(versions(YAML, "v9", "C1"))
        .extracting(DataSourceVersion::getName, DataSourceVersion::getVersion)
        .containsExactly(tuple("All of Us", "CDRv1"), tuple("gnomAD", "unknown"));
    assertThat(versions(YAML, "v1", "C9"))
        .extracting(DataSourceVersion::getName, DataSourceVersion::getVersion)
        .containsExactly(tuple("All of Us", "unknown"), tuple("gnomAD", "3.0"));
  }

  @Test
  void rejectsASourceThatDependsOnNeither() {
    String bad = "sources:\n  - name: X\n    dependsOn: other\n    versions: {}\n";

    assertThatThrownBy(() -> versions(bad, "v1", "C1")).hasMessageContaining("dependsOn");
  }

  /** The file that ships in the jar parses, and every source in it is named and described. */
  @Test
  void bundledFile_loads() {
    DataSourceCatalog catalog =
        new DataSourceCatalog(
            new BigQueryProperties("b", "p", "d", "v3", "aou-via-dev.foxtrot_synthetic"));

    assertThat(catalog.versions())
        .extracting(DataSourceVersion::getName)
        .contains("All of Us", "gnomAD", "ClinVar", "SpliceAI", "LOFTEE");
    assertThat(catalog.versions()).noneMatch(s -> s.getVersion().equals("unknown"));
  }

  @Test
  void bundledFile_reportsUnknownForAnUnlistedDeployment() {
    DataSourceCatalog catalog =
        new DataSourceCatalog(new BigQueryProperties("b", "p", "d", "v99", "proj.C0000"));

    assertThat(catalog.versions()).allMatch(s -> s.getVersion().equals("unknown"));
  }
}
