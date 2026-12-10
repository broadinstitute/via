-- Mock of the real `<prefix>_cohort_an(sample_names, vids, lookup_locations)`: for each distinct
-- VID, how many of the cohort are in the callset (cohort_size) and how many alleles they have
-- called there (an). Placeholders are filled in by load_bq.sh.
--
--   * The callset is every person_id from 1 to @CALLSET_SIZE@ (CALLSET_SIZE in use_cases/common.py).
--   * A participant with a call adds 2 alleles, or 1 for a male on chrX outside the pseudoautosomal
--     regions (even person_ids are male; see is_male in use_cases/common.py); a no-call adds none.
--     On chrY a male adds 1 and a female adds none. That is an assumption about the real function.
--     The chrY pseudoautosomal regions aren't modeled. No-calls come from the `cohort_an_no_calls`
--     table.
--   * an is 0 when nobody in the cohort has a call, and NULL for a VID whose location isn't in
--     lookup_locations, as in the real function.
CREATE OR REPLACE TABLE FUNCTION `@DATASET@.@PREFIX@_cohort_an`(
  sample_names ARRAY<STRING>, vids ARRAY<STRING>, lookup_locations ARRAY<INT64>)
AS (
  WITH cohort AS (
    SELECT DISTINCT CAST(id AS INT64) AS person_id
    FROM UNNEST(sample_names) AS id
    WHERE CAST(id AS INT64) BETWEEN 1 AND @CALLSET_SIZE@
  ),
  requested AS (
    SELECT DISTINCT
      vid,
      SPLIT(vid, '-')[OFFSET(0)] AS contig,
      CAST(SPLIT(vid, '-')[OFFSET(1)] AS INT64) AS position
    FROM UNNEST(vids) AS vid
  ),
  sites AS (
    SELECT
      vid,
      contig,
      CASE contig WHEN 'X' THEN 23 WHEN 'Y' THEN 24 ELSE CAST(contig AS INT64) END * 1000000000000 + position AS location,
      (contig = 'X'
        AND NOT (position BETWEEN 10001 AND 2781479 OR position BETWEEN 155701383 AND 156030895))
        OR contig = 'Y' AS haploid_in_males
    FROM requested
  ),
  no_calls AS (
    SELECT vid, person_id
    FROM `@DATASET@.cohort_an_no_calls`, UNNEST(person_ids) AS person_id
    WHERE vid IN UNNEST(vids)
  )
  SELECT
    s.vid,
    COUNT(c.person_id) AS cohort_size,
    IF(lookup_locations IS NOT NULL AND s.location NOT IN UNNEST(lookup_locations),
       NULL,
       IFNULL(SUM(IF(c.person_id IS NULL OR n.person_id IS NOT NULL, 0,
                     IF(s.contig = 'Y' AND MOD(c.person_id, 2) = 1, 0,
                        IF(s.haploid_in_males AND MOD(c.person_id, 2) = 0, 1, 2)))), 0)) AS an
  FROM sites AS s
  LEFT JOIN cohort AS c ON TRUE
  LEFT JOIN no_calls AS n ON n.vid = s.vid AND n.person_id = c.person_id
  GROUP BY s.vid, s.contig, s.location
);
