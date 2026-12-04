#!/usr/bin/env python3
"""
Generates a synthetic variant-carriers table: for each variant, the participants who carry it.

    vid       chr-pos-ref-alt, as the VAT keys it
    het_ids   person_ids heterozygous for the alternate allele
    hom_ids   person_ids homozygous for it
    hemi_ids  person_ids hemizygous for it (males, on chrX and chrY)

This is the shape of the real genotype-level source for phenotype-matched allele counts: joined
to the matched participants and to ancestry_preds, it gives AC, zygosity and, with an AN worked
out separately, AF per variant and ancestry group. It holds carriers only, no reference calls, so
it says nothing about AN.

Who is in it:

  * Only participants with a row in ancestry_preds carry anything -- that's the stand-in for "has
    genotype data", so the 1% with no prediction are never carriers.
  * Only variants in the VAT get a row, and only if someone carries them. A variant nobody
    carries has no row.
  * A use case variant with `matched` counts has exactly those among its use case's participants:
    `carriers_ac` alternate alleles, `homozygotes` of them in homozygotes. Who carries it leans
    toward the ancestry groups where the variant is more frequent. Checked before writing.
  * Everyone else is drawn at Hardy-Weinberg from the variant's All of Us frequency in their own
    ancestry group, so a search over any other condition sees a random slice of the biobank.

Needs the VAT and the condition lookup tables' participants, so run after generate_vat_synthetic.py
(and with the same --seed as generate_condition_lookup_tables_synthetic.py).

Usage:
    python3 data/synthetic/generators/generate_variant_carriers_synthetic.py
"""

import argparse
import json
import random

from generate_condition_lookup_tables_synthetic import (
    assign_persons, build_ancestry_preds, use_case_persons, write_ndjson)
from use_cases import USE_CASES
from use_cases.common import _rng, is_male

AOU_POPULATIONS = ["afr", "amr", "eas", "eur", "mid", "oth", "sas"]

# A group with no frequency for a curated variant can still be picked to make up the count, just
# rarely; this is the weight that gives it.
FLOOR_WEIGHT = 1e-4


def load_vat(path):
    """vid -> the columns the draw needs: contig and per-group allele frequency."""
    rows = {}
    with open(path) as fh:
        for line in fh:
            r = json.loads(line)
            rows[r["vid"]] = {
                "contig": r["contig"],
                "af": {pop: r[f"gvs_{pop}_af"] or 0.0 for pop in AOU_POPULATIONS},
                "order": (r["contig"], r["position"]),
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


def weighted_sample(rng, candidates, weights, k):
    """k distinct candidates, favoring higher weights (Efraimidis-Spirakis)."""
    keyed = sorted(((rng.random() ** (1 / w), c) for c, w in zip(candidates, weights)), reverse=True)
    return [c for _, c in keyed[:k]]


def draw_exact(rng, persons, labels, af, matched):
    """Carriers among a use case's participants with exactly its homozygote and carrier counts."""
    pool = sorted(persons)
    weights = [af[labels[p].lower()] + FLOOR_WEIGHT for p in pool]
    hom = weighted_sample(rng, pool, [w * w for w in weights], matched.homozygotes)
    rest = [(p, w) for p, w in zip(pool, weights) if p not in set(hom)]
    het = weighted_sample(rng, [p for p, _ in rest], [w for _, w in rest],
                          matched.carriers_ac - 2 * matched.homozygotes)
    return het, hom


def draw_background(rng, persons, labels, af, contig):
    """Hardy-Weinberg genotypes, each person at their own ancestry group's frequency."""
    het, hom, hemi = [], [], []
    hemizygous_contig = contig in ("chrX", "chrY")
    for p in persons:
        freq = af[labels[p].lower()]
        u = rng.random()
        if hemizygous_contig and is_male(p):
            if u < freq:
                hemi.append(p)
        elif contig == "chrY":
            continue  # females have no Y
        elif u < freq * freq:
            hom.append(p)
        elif u < freq * freq + 2 * freq * (1 - freq):
            het.append(p)
    return het, hom, hemi


def build_carriers(seed, vat):
    assignment = assign_persons(random.Random(seed))
    labels = {r["research_id"]: r["ancestry_pred_other"].upper()
              for r in build_ancestry_preds(seed, assignment)}
    genotyped = sorted(labels)
    specs = curated_specs(assignment)

    rows, exact = [], {}
    for vid, info in sorted(vat.items(), key=lambda kv: kv[1]["order"]):
        rng = _rng(vid, f"carriers-{seed}")
        contig, af = info["contig"], info["af"]
        if vid in specs:
            if contig in ("chrX", "chrY"):
                raise SystemExit(f"ERROR: {vid}: exact counts on a sex chromosome aren't supported")
            persons, matched = specs[vid]
            # Exact counts inside the use case, background draws for everyone else.
            het, hom = draw_exact(rng, persons, labels, af, matched)
            others = [p for p in genotyped if p not in persons]
            bh, bm, _ = draw_background(rng, others, labels, af, contig)
            het, hom, hemi = het + bh, hom + bm, []
            exact[vid] = (persons, matched)
        else:
            het, hom, hemi = draw_background(rng, genotyped, labels, af, contig)
        if het or hom or hemi:
            rows.append({"vid": vid, "het_ids": sorted(het), "hom_ids": sorted(hom), "hemi_ids": sorted(hemi)})

    # Fail loudly rather than write a table that contradicts the use cases' curated counts.
    by_vid = {r["vid"]: r for r in rows}
    for vid, (persons, m) in exact.items():
        r = by_vid.get(vid, {"het_ids": [], "hom_ids": []})
        het, hom = persons.intersection(r["het_ids"]), persons.intersection(r["hom_ids"])
        if (len(het) + 2 * len(hom), len(hom)) != (m.carriers_ac, m.homozygotes):
            raise SystemExit(f"ERROR: {vid}: generated {len(het)} het, {len(hom)} hom; wanted {m}")
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--vat", default="data/synthetic/tables/synthetic_foxtrot_vat.ndjson")
    ap.add_argument("--out", default="data/synthetic/tables/synthetic_variant_carriers.ndjson")
    ap.add_argument("--schema", default="data/synthetic/schemas/variant_carriers_schema.json",
                    help="BQ schema JSON to validate generated fields against; empty to skip.")
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    write_ndjson(args.out, build_carriers(args.seed, load_vat(args.vat)), args.schema or None)


if __name__ == "__main__":
    main()
