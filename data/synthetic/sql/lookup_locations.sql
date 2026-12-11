-- Mock of the real `<prefix>_lookup_locations(vids)`: the sorted locations a list of VIDs needs.
-- A location is the contig number times 10^12 plus the position (X is 23, Y 24), as GVS encodes it.
-- Placeholders are filled in by load_bq.sh.
CREATE OR REPLACE FUNCTION `@DATASET@.@PREFIX@_lookup_locations`(vids ARRAY<STRING>)
RETURNS ARRAY<INT64>
AS ((
  SELECT ARRAY_AGG(location ORDER BY location)
  FROM (
    SELECT DISTINCT
      CASE SPLIT(vid, '-')[OFFSET(0)] WHEN 'X' THEN 23 WHEN 'Y' THEN 24
           ELSE CAST(SPLIT(vid, '-')[OFFSET(0)] AS INT64) END * 1000000000000
        + CAST(SPLIT(vid, '-')[OFFSET(1)] AS INT64) AS location
    FROM UNNEST(vids) AS vid
  )
));
