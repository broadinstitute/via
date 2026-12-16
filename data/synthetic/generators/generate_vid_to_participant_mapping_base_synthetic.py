#!/usr/bin/env python3
"""
Generates the synthetic genotype-level tables that phenotype-matched allele counts are computed
from, in the shapes of the real ones (see COHORT_AN.md in the GATK repo's variantstore docs):

    vid_to_participant_mapping_base   one row per variant with carriers
        vid       chr-pos-ref-alt, as the VAT keys it
        het_ids   person_ids heterozygous for the alternate allele
        hom_ids   person_ids homozygous for it
        hemi_ids  person_ids hemizygous for it (males, on chrX outside the pseudoautosomal regions,
                  and on chrY)

    cohort_an_no_calls                what the mock `cohort_an` function needs to work out AN
        vid         the variant
        person_ids  participants with no call at its site

The mapping table holds carriers only, so it says nothing about AN. AN comes from the mock
`<prefix>_cohort_an` function (sql/cohort_an.sql), which counts the cohort's participants who are in
the callset and have a call at the site: 2 alleles each, 1 for males on chrX outside the PAR
regions, 1 for males on chrY and none for females there, none for no-calls.

The mock callset is every participant with person_id up to CALLSET_SIZE (use_cases/common.py), so
the whole synthetic population is in it and is a tiny slice of it: the VAT's whole-callset AN of
about 490,000 is twice that size. The mock mapping table only has the participants we generate, not
the other ~240,000, so it can't reproduce the VAT's whole-callset AC; a phenotype-matched cohort's
counts only ever have to be less than those, which they are.

Who is in the mapping table:

  * Only variants in the VAT get a row, and only if someone carries them. On chrY only males carry
    (hemizygous) and only males have a call, which is an assumption about the real function: the
    app doesn't support chrY yet, but the underlying data exists. The chrY pseudoautosomal regions
    aren't modeled.
  * A use case variant with `matched` counts has exactly those among its use case's participants:
    `carriers_ac` alternate alleles, `homozygotes` of them in homozygotes. Checked before writing.
  * Everyone else is drawn at Hardy-Weinberg from the variant's All of Us frequency
    (gvs_all_af), so a search over any other condition sees a random slice of the biobank.
  * Nobody with no call at a variant carries it.

Needs the VAT and the condition lookup tables' participants, so run after generate_vat_synthetic.py
(and with the same --seed as generate_condition_lookup_tables_synthetic.py).

Usage:
    python3 data/synthetic/generators/generate_vid_to_participant_mapping_base_synthetic.py
"""

import argparse
import json
import os
import random

from generate_condition_lookup_tables_synthetic import assign_persons, use_case_persons, write_ndjson
from use_cases import USE_CASES
from use_cases.common import CALLSET_SIZE, _rng, haploid_in_males, is_male

# The share of participants with no call at a given site. Small, as in a real callset, but enough
# that some matched cohorts have an AN below twice their size.
NO_CALL_RATE = 0.004


def load_vat(path):
    """vid -> its contig, position and All of Us allele frequency, in genome order."""
    rows = {}
    with open(path) as fh:
        for line in fh:
            r = json.loads(line)
            rows[r["vid"]] = {
                "contig": r["contig"],
                "position": r["position"],
                "af": r["gvs_all_af"] or 0.0,
            }
    return rows


def curated_specs(assignment):
    """vid -> (the use case's participants, its Matched counts), for variants with exact counts."""
    specs = {}
    for case in USE_CASES:
        persons = None
        for v in case.variants:
            if v.matched is None or v.aou is None:
                continue
            if v.vid in specs:
                raise SystemExit(f"ERROR: {v.vid} has matched counts in two use cases")
            persons = persons or use_case_persons(case, assignment)
            m = v.matched
            if m.homozygotes * 2 > m.carriers_ac or m.carriers_ac - m.homozygotes > len(persons):
                raise SystemExit(f"ERROR: {v.vid}: {m} doesn't fit {len(persons)} participants")
            specs[v.vid] = (persons, m)
    return specs


def draw_exact(rng, persons, matched):
    """Carriers among a use case's participants with exactly its homozygote and carrier counts."""
    pool = sorted(persons)
    hom = rng.sample(pool, matched.homozygotes)
    rest = [p for p in pool if p not in set(hom)]
    het = rng.sample(rest, matched.carriers_ac - 2 * matched.homozygotes)
    return het, hom


def draw_background(rng, persons, af, haploid):
    """Hardy-Weinberg genotypes; males are hemizygous where `haploid`."""
    het, hom, hemi = [], [], []
    for p in persons:
        u = rng.random()
        if haploid and is_male(p):
            if u < af:
                hemi.append(p)
        elif u < af * af:
            hom.append(p)
        elif u < af * af + 2 * af * (1 - af):
            het.append(p)
    return het, hom, hemi


def build_tables(seed, vat):
    assignment = assign_persons(random.Random(seed))
    everyone = sorted({p for ids in assignment.values() for p in ids})
    if everyone[-1] > CALLSET_SIZE:
        raise SystemExit(f"ERROR: participant {everyone[-1]} is outside the {CALLSET_SIZE}-participant callset")
    specs = curated_specs(assignment)

    rows, no_calls, exact = [], [], {}
    for vid, info in sorted(vat.items(), key=lambda kv: (kv[1]["contig"], kv[1]["position"])):
        contig = info["contig"]
        rng = _rng(vid, f"carriers-{seed}")
        haploid = haploid_in_males(contig, info["position"]) or contig == "chrY"
        # Females have no Y, so they are never called there and never carry it.
        eligible = [p for p in everyone if is_male(p)] if contig == "chrY" else everyone

        # No-calls are drawn first, from a stream of their own, so who carries what never moves them.
        nc_rng = _rng(vid, f"no-calls-{seed}")
        missing = {p for p in eligible if nc_rng.random() < NO_CALL_RATE}

        if vid in specs:
            if haploid:
                raise SystemExit(f"ERROR: {vid}: exact counts on a sex chromosome aren't supported")
            persons, matched = specs[vid]
            # A curated use case participant is never a no-call at its curated variant, so its counts stay exact.
            missing -= persons
            het, hom = draw_exact(rng, persons, matched)
            others = [p for p in eligible if p not in persons and p not in missing]
            bh, bm, _ = draw_background(rng, others, info["af"], False)
            het, hom, hemi = het + bh, hom + bm, []
            exact[vid] = (persons, matched)
        else:
            het, hom, hemi = draw_background(
                rng, [p for p in eligible if p not in missing], info["af"], haploid)
        if het or hom or hemi:
            rows.append({"vid": vid, "het_ids": sorted(het), "hom_ids": sorted(hom), "hemi_ids": sorted(hemi)})
        if missing:
            no_calls.append({"vid": vid, "person_ids": sorted(missing)})

    # Fail loudly rather than write a table that contradicts the use cases' curated counts.
    by_vid = {r["vid"]: r for r in rows}
    for vid, (persons, m) in exact.items():
        r = by_vid.get(vid, {"het_ids": [], "hom_ids": []})
        het, hom = persons.intersection(r["het_ids"]), persons.intersection(r["hom_ids"])
        if (len(het) + 2 * len(hom), len(hom)) != (m.carriers_ac, m.homozygotes):
            raise SystemExit(f"ERROR: {vid}: generated {len(het)} het, {len(hom)} hom; wanted {m}")
    # And nobody carries a variant they have no call at.
    missing_by_vid = {r["vid"]: set(r["person_ids"]) for r in no_calls}
    for r in rows:
        carriers = set(r["het_ids"]) | set(r["hom_ids"]) | set(r["hemi_ids"])
        if carriers & missing_by_vid.get(r["vid"], set()):
            raise SystemExit(f"ERROR: {r['vid']}: a carrier with no call")
    return rows, no_calls


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--vat", default="data/synthetic/tables/synthetic_foxtrot_vat.ndjson")
    ap.add_argument("--out-dir", default="data/synthetic/tables")
    ap.add_argument("--schema-dir", default="data/synthetic/schemas",
                    help="Directory of BQ schema JSONs, for field validation.")
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    rows, no_calls = build_tables(args.seed, load_vat(args.vat))
    for filename, table, schema in [
        ("synthetic_vid_to_participant_mapping_base.ndjson", rows, "vid_to_participant_mapping_base_schema.json"),
        ("synthetic_cohort_an_no_calls.ndjson", no_calls, "cohort_an_no_calls_schema.json"),
    ]:
        write_ndjson(
            os.path.join(args.out_dir, filename),
            table,
            os.path.join(args.schema_dir, schema) if args.schema_dir else None,
        )


if __name__ == "__main__":
    main()
