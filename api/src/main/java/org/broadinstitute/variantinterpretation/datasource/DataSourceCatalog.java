package org.broadinstitute.variantinterpretation.datasource;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.Map;
import org.broadinstitute.variantinterpretation.model.DataSourceVersion;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

/**
 * The versions of the external data sources behind this deployment, read from
 * config/data-source-versions.yaml.
 *
 * <p>A source's version is a function of either the VAT table or the CDR the instance is pointed
 * at, so each source in the file maps one of those to a version. A VAT or CDR the file doesn't
 * list isn't an error (yet): the source is still reported, with version "unknown".
 */
@Component
public class DataSourceCatalog {

  private static final Logger log = LoggerFactory.getLogger(DataSourceCatalog.class);

  static final String RESOURCE = "config/data-source-versions.yaml";
  static final String UNKNOWN = "unknown";

  private record Catalog(List<Entry> sources) {}

  private record Entry(
      String name,
      String description,
      String url,
      String dependsOn,
      Map<String, String> versions) {}

  private final List<DataSourceVersion> sources;

  @Autowired
  public DataSourceCatalog(BigQueryProperties properties) {
    this(load(), properties.vatTableId(), properties.cdrDataset());
  }

  DataSourceCatalog(InputStream yaml, String vatTableId, String cdrDataset) {
    this(parse(yaml), vatTableId, cdrDataset);
  }

  private DataSourceCatalog(Catalog catalog, String vatTableId, String cdrDataset) {
    this.sources =
        catalog.sources().stream().map(entry -> resolve(entry, vatTableId, cdrDataset)).toList();
  }

  /** Every configured source, at the version matching this deployment's VAT and CDR. */
  public List<DataSourceVersion> versions() {
    return sources;
  }

  private static DataSourceVersion resolve(Entry entry, String vatTableId, String cdrDataset) {
    String key =
        switch (entry.dependsOn() == null ? "" : entry.dependsOn()) {
          case "vat" -> vatTableId;
          case "cdr" -> cdrDataset;
          default ->
              throw new IllegalStateException(
                  "%s: %s: dependsOn must be \"vat\" or \"cdr\", got: %s"
                      .formatted(RESOURCE, entry.name(), entry.dependsOn()));
        };
    String version = entry.versions() == null ? null : entry.versions().get(key);
    if (version == null) {
      log.warn(
          "No {} version configured for {} {}; reporting it as unknown. Add it to {}.",
          entry.name(),
          entry.dependsOn().toUpperCase(),
          key,
          RESOURCE);
      version = UNKNOWN;
    }
    return new DataSourceVersion()
        .name(entry.name())
        .version(version)
        .description(entry.description())
        .url(entry.url())
        .dependsOn(DataSourceVersion.DependsOnEnum.fromValue(entry.dependsOn()))
        .dependsOnValue(key);
  }

  private static Catalog load() {
    try (InputStream in = new ClassPathResource(RESOURCE).getInputStream()) {
      return parse(in);
    } catch (IOException e) {
      throw new IllegalStateException("Could not read " + RESOURCE, e);
    }
  }

  private static Catalog parse(InputStream in) {
    Object raw = new Yaml(new SafeConstructor(new LoaderOptions())).load(in);
    Catalog catalog = new ObjectMapper().convertValue(raw, Catalog.class);
    if (catalog == null || catalog.sources() == null) {
      throw new IllegalStateException(RESOURCE + " must have a top-level \"sources\" list");
    }
    return catalog;
  }
}
