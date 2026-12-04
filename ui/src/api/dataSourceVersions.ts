import { apiFetch } from "./client";

export interface DataSourceVersion {
  name: string;
  version: string;
  /** What VIA takes from the source, as a sentence fragment. */
  description: string | null;
  url: string | null;
  /** The deployment setting that decides this source's version; absent for one that ships inside VIA. */
  dependsOn?: "vat" | "cdr" | null;
  /** The VAT table id or CDR dataset in use, whether or not this source has a version for it. */
  dependsOnValue?: string | null;
}

/** What the API reports as a source's version when this deployment's VAT or CDR isn't one it has versions for. */
export const UNKNOWN_VERSION = "unknown";

export const fetchDataSourceVersions = () => apiFetch<DataSourceVersion[]>("/sources");
