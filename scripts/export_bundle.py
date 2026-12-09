#!/usr/bin/env python3
"""Build and validate the open-data dist/perks.json bundle from catalog/programs.json.

  python3 -I scripts/export_bundle.py              write dist/perks.json and print category counts and stats
  python3 -I scripts/export_bundle.py --check      verify dist/perks.json matches catalog/programs.json and schema
  python3 -I scripts/export_bundle.py --stats      print JSON summary stats for catalog/programs.json
  python3 -I scripts/export_bundle.py --self-test  run seeded tests; writes nothing to the repository

Stdlib only. Output is a clean open-data JSON array ready for Website sync (no cs_* or evidence fields).
Exit 0: clean. Exit 1: validation or drift finding. Exit 2: bad arguments or missing input file.
"""
import json
import os
import re
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG = os.path.join(ROOT, "catalog", "programs.json")
OUT_FILE = os.path.join(ROOT, "dist", "perks.json")

BUCKETS = ("incorporated", "funded_or_partner")
CATEGORIES = (
    "cloud-gpu",
    "ai-inference",
    "dev-tools",
    "analytics",
    "finance-legal",
    "design-productivity",
    "security",
    "other",
)
COVERS = ("cpu", "gpu", "inference", "other")
OPEN_FIELDS = (
    "id",
    "program",
    "provider",
    "bucket",
    "category",
    "credit_first",
    "credit_first_computed",
    "credit_max",
    "credit_max_computed",
    "amount_note",
    "covers",
    "requirements",
    "max_age_years",
    "funding_rule",
    "term",
    "traps",
    "link",
    "source",
    "checked",
    "apply_steps",
)
TRAP_FIELDS = ("card_required", "expiry", "overage", "trains_on_data", "other")
DASHES = ("\u2014", "\u2013")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})")
EXAMPLE_DOMAINS = re.compile(r"(^|\.)(example\.(com|org|net)|[a-z0-9-]+\.invalid)$")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
HTTPS = re.compile(r"^https://[^/\s]+\S*$")


class BundleError(Exception):
    """Missing or unreadable input file."""


def load_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError) as e:
        raise BundleError(f"cannot read {path}: {e}") from e


def has_private_key(node):
    if isinstance(node, dict):
        for k, v in node.items():
            if k.startswith("cs_") or k == "evidence" or has_private_key(v):
                return True
    elif isinstance(node, list):
        return any(has_private_key(x) for x in node)
    return False


def strings(node):
    if isinstance(node, str):
        yield node
    elif isinstance(node, dict):
        for v in node.values():
            yield from strings(v)
    elif isinstance(node, list):
        for x in node:
            yield from strings(x)


def validate_perk(row, index):
    where = f"perk[{index}] ({row.get('id', '?') if isinstance(row, dict) else '?'})"
    if not isinstance(row, dict):
        return [f"{where}: not an object"]
    out = []
    if set(row) != set(OPEN_FIELDS):
        extra = sorted(set(row) - set(OPEN_FIELDS))
        missing = sorted(set(OPEN_FIELDS) - set(row))
        if extra:
            out.append(f"{where}: unexpected fields {extra}")
        if missing:
            out.append(f"{where}: missing fields {missing}")
    if has_private_key(row):
        out.append(f"{where}: contains a private key (cs_* or evidence)")
    if row.get("bucket") not in BUCKETS:
        out.append(f"{where}: invalid bucket {row.get('bucket')!r}")
    if row.get("category") not in CATEGORIES:
        out.append(f"{where}: invalid category {row.get('category')!r}")
    if not isinstance(row.get("covers"), list) or not row["covers"] or not set(row["covers"]) <= set(COVERS):
        out.append(f"{where}: invalid covers")
    traps = row.get("traps")
    if not isinstance(traps, dict) or set(traps) != set(TRAP_FIELDS):
        out.append(f"{where}: invalid traps object")
    for url_key in ("link", "source"):
        if not HTTPS.match(str(row.get(url_key) or "")):
            out.append(f"{where}: {url_key} is not an https URL")
    if not DATE.match(str(row.get("checked") or "")):
        out.append(f"{where}: invalid checked date")
    for s in strings(row):
        if any(d in s for d in DASHES):
            out.append(f"{where}: contains an em or en dash")
            break
    for s in strings(row):
        m = EMAIL.search(s)
        if m and not EXAMPLE_DOMAINS.search(m.group(1).lower()):
            out.append(f"{where}: contains an email address")
            break
    return out


def build_bundle(catalog):
    """Return canonical open-data list of perk dicts from catalog/programs.json."""
    rank = {b: i for i, b in enumerate(BUCKETS)}
    rows = sorted(
        catalog.get("rows") or [],
        key=lambda r: (
            rank.get(r.get("bucket"), len(BUCKETS)),
            str(r.get("provider", "")).lower(),
            str(r.get("program", "")).lower(),
        ),
    )
    return [{k: r.get(k) for k in OPEN_FIELDS} for r in rows]


def render_bundle(perks):
    return json.dumps(perks, indent=1, ensure_ascii=False) + "\n"


def compute_stats(catalog, perks):
    bucket_counts = {b: 0 for b in BUCKETS}
    category_counts = {c: 0 for c in CATEGORIES}
    cover_counts = {c: 0 for c in COVERS}
    with_credit_max = 0
    total_stated_max_usd = 0
    for p in perks:
        b = p.get("bucket")
        if b in bucket_counts:
            bucket_counts[b] += 1
        cat = p.get("category")
        if cat in category_counts:
            category_counts[cat] += 1
        for cov in p.get("covers") or []:
            if cov in cover_counts:
                cover_counts[cov] += 1
        cmax = p.get("credit_max")
        if isinstance(cmax, (int, float)) and not isinstance(cmax, bool):
            with_credit_max += 1
            if not p.get("credit_max_computed"):
                total_stated_max_usd += int(cmax)
    return {
        "total": len(perks),
        "checked": catalog.get("checked"),
        "buckets": bucket_counts,
        "categories": category_counts,
        "covers": cover_counts,
        "with_credit_max": with_credit_max,
        "total_stated_max_usd": total_stated_max_usd,
    }


def format_stats(stats):
    lines = [
        f"bundle: {stats['total']} perks (checked {stats['checked']})",
        f"buckets: incorporated={stats['buckets']['incorporated']}, "
        f"funded_or_partner={stats['buckets']['funded_or_partner']}",
        "categories: " + ", ".join(f"{k}={v}" for k, v in stats["categories"].items() if v > 0),
        "covers: " + ", ".join(f"{k}={v}" for k, v in stats["covers"].items()),
        f"credit_max: {stats['with_credit_max']} programs state a dollar cap "
        f"(catalog stated sum: ${stats['total_stated_max_usd']:,}, computed here)",
    ]
    return "\n".join(lines)


def check_bundle(catalog_path=CATALOG, out_path=OUT_FILE):
    catalog = load_json(catalog_path)
    perks = build_bundle(catalog)
    findings = []
    if not perks:
        findings.append("bundle is empty")
    seen_ids = set()
    for i, perk in enumerate(perks):
        findings.extend(validate_perk(perk, i))
        pid = perk.get("id")
        if pid in seen_ids:
            findings.append(f"duplicate id: {pid}")
        seen_ids.add(pid)
    expected_text = render_bundle(perks)
    try:
        with open(out_path, encoding="utf-8") as f:
            actual_text = f.read()
    except OSError:
        findings.append(f"{out_path} is missing; run python3 -I scripts/export_bundle.py")
    else:
        if actual_text != expected_text:
            findings.append(f"{out_path} is out of date; run python3 -I scripts/export_bundle.py")
    return findings, compute_stats(catalog, perks)


def write_bundle(catalog_path=CATALOG, out_path=OUT_FILE):
    catalog = load_json(catalog_path)
    perks = build_bundle(catalog)
    findings = []
    for i, perk in enumerate(perks):
        findings.extend(validate_perk(perk, i))
    if findings:
        return findings, None
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(render_bundle(perks))
    return [], compute_stats(catalog, perks)


def self_test():
    sample_row = {
        "id": "acme-gpu",
        "program": "Acme GPU Credits",
        "provider": "Acme",
        "bucket": "incorporated",
        "category": "cloud-gpu",
        "credit_first": 500,
        "credit_first_computed": False,
        "credit_max": 5000,
        "credit_max_computed": False,
        "amount_note": "$500 to $5,000 in GPU credits.",
        "covers": ["gpu"],
        "requirements": ["Registered company"],
        "max_age_years": 5,
        "funding_rule": "none",
        "term": "12 months",
        "traps": {
            "card_required": True,
            "expiry": "12 months",
            "overage": "bills",
            "trains_on_data": None,
            "other": [],
        },
        "link": "https://acme.example/apply",
        "source": "https://acme.example/startups",
        "checked": "2026-11-12",
        "apply_steps": ["Open link.", "Submit form."],
    }
    cases = []
    with tempfile.TemporaryDirectory() as d:
        cat_path = os.path.join(d, "programs.json")
        out_path = os.path.join(d, "dist", "perks.json")
        with open(cat_path, "w", encoding="utf-8") as f:
            json.dump({"version": 1, "checked": "2026-11-12", "rows": [sample_row]}, f)

        missing_findings, _ = check_bundle(cat_path, out_path)
        cases.append(("missing dist/perks.json fails --check", bool(missing_findings)))

        write_findings, stats = write_bundle(cat_path, out_path)
        cases.append(("write_bundle writes clean bundle", not write_findings and stats["total"] == 1))
        cases.append(("stats count category correctly", stats["categories"]["cloud-gpu"] == 1))

        ok_findings, _ = check_bundle(cat_path, out_path)
        cases.append(("matching dist/perks.json passes --check", not ok_findings))

        with open(out_path, "w", encoding="utf-8") as f:
            f.write("[]\n")
        drift_findings, _ = check_bundle(cat_path, out_path)
        cases.append(("stale dist/perks.json fails --check", bool(drift_findings)))

    bad_row = dict(sample_row, cs_note="private")
    cases.append(("cs_* field rejected by validate_perk", bool(validate_perk(bad_row, 0))))
    bad_cat = dict(sample_row, category="invalid-cat")
    cases.append(("unknown category rejected by validate_perk", bool(validate_perk(bad_cat, 0))))

    bad = 0
    for name, ok in cases:
        bad += not ok
        print(f"self-test: {'ok   ' if ok else 'WRONG'} {name}")
    print(f"self-test: {len(cases) - bad} of {len(cases)} cases behave")
    return 1 if bad else 0


def main(argv):
    args = argv[1:]
    try:
        if args == ["--self-test"]:
            return self_test()
        if args == ["--check"]:
            findings, stats = check_bundle()
            for line in findings:
                print(f"export: {line}")
            print(format_stats(stats))
            return 1 if findings else 0
        if args == ["--stats"]:
            catalog = load_json(CATALOG)
            perks = build_bundle(catalog)
            print(json.dumps(compute_stats(catalog, perks), indent=2))
            return 0
        if not args:
            findings, stats = write_bundle()
            for line in findings:
                print(f"export: {line}")
            if findings:
                return 1
            print(format_stats(stats))
            print(f"wrote {os.path.relpath(OUT_FILE, ROOT)}")
            return 0
        print(__doc__.split("\n\n")[1])
        return 2
    except BundleError as e:
        print(f"export: {e}")
        return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
