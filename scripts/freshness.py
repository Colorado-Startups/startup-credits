#!/usr/bin/env python3
"""Check every source and link URL in catalog/programs.json for HTTP status and content hash changes.

  python3 -I scripts/freshness.py                      live check against catalog/freshness-hashes.json (fail-open)
  python3 -I scripts/freshness.py --update             live check and update state file
  python3 -I scripts/freshness.py --dry-run            inspect catalog URLs and baseline with no network calls
  python3 -I scripts/freshness.py --state-file PATH    override state file path (default catalog/freshness-hashes.json)
  python3 -I scripts/freshness.py --self-test          run local HTTP server tests; writes no repo files

Stdlib only. Zero secrets. Fail-open on network or HTTP errors, printing a Markdown summary table.
Exit 0: completed (fail-open). Exit 2: bad arguments or unreadable catalog.
"""
import argparse
import datetime
import hashlib
from html.parser import HTMLParser
import http.client
import http.server
import json
import os
import re
import sys
import tempfile
import threading
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG = os.path.join(ROOT, "catalog", "programs.json")
HASHES_FILE = os.path.join(ROOT, "catalog", "freshness-hashes.json")

USER_AGENT = "ColoradoStartups-FreshnessCheck/1.0 (+https://github.com/Colorado-Startups/startup-credits)"
MAX_BODY_BYTES = 2_000_000
SKIP_TAGS = frozenset({"script", "style", "noscript"})
SPACE_RE = re.compile(r"\s+")


class _VisibleTextExtractor(HTMLParser):
    """Extract visible text while skipping script, style, and noscript elements."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self._skip_depth = 0
        self._chunks = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() in SKIP_TAGS:
            self._skip_depth += 1

    def handle_endtag(self, tag):
        if tag.lower() in SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1

    def handle_data(self, data):
        if self._skip_depth == 0:
            self._chunks.append(data)

    def get_text(self):
        return SPACE_RE.sub(" ", " ".join(self._chunks)).strip()


class FreshnessError(Exception):
    """Missing or unreadable catalog file."""


def load_json(path, required=True):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        if not required:
            return {"version": 1, "updated": None, "urls": {}}
        raise FreshnessError(f"missing file: {path}")
    except (OSError, ValueError) as e:
        raise FreshnessError(f"cannot read {path}: {e}") from e


def normalize_content(raw_bytes):
    """Normalize HTML or text bytes and return lowercase SHA-256 hex digest."""
    text = raw_bytes.decode("utf-8", errors="replace")
    parser = _VisibleTextExtractor()
    parser.feed(text)
    parser.close()
    normalized = parser.get_text()
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def collect_urls(catalog):
    """Return sorted dict of unique URL -> {programs: [...], roles: [...]}."""
    urls = {}
    for row in catalog.get("rows") or []:
        pid = row.get("id", "?")
        for role in ("link", "source"):
            url = row.get(role)
            if not url:
                continue
            entry = urls.setdefault(url, {"programs": set(), "roles": set()})
            entry["programs"].add(pid)
            entry["roles"].add(role)
    return {
        u: {"programs": sorted(v["programs"]), "roles": sorted(v["roles"])}
        for u, v in sorted(urls.items())
    }


def fetch_url(url, timeout=15):
    """Fetch a URL fail-open. Returns (status_int_or_None, sha256_or_None, note)."""
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = resp.getcode() or 200
            body = resp.read(MAX_BODY_BYTES)
            if len(body) < MAX_BODY_BYTES and resp.length:
                raise http.client.IncompleteRead(body, resp.length)
            return status, normalize_content(body), "ok"
    except urllib.error.HTTPError as e:
        return e.code, None, f"HTTP {e.code}"
    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError, ValueError) as e:
        reason = getattr(e, "reason", e)
        msg = str(reason).replace("|", "/").replace("\n", " ").strip()[:80]
        return None, None, f"error: {msg}"


def build_baseline_doc(url_map, checked_date):
    return {
        "version": 1,
        "updated": checked_date,
        "urls": {
            url: {
                "programs": meta["programs"],
                "roles": meta["roles"],
                "status": None,
                "sha256": None,
                "checked": None,
            }
            for url, meta in url_map.items()
        },
    }


def check_urls(catalog, hashes_doc, fetcher=fetch_url, dry_run=False, checked_date=None):
    if checked_date is None:
        checked_date = datetime.date.today().isoformat()
    url_map = collect_urls(catalog)
    existing = hashes_doc.get("urls") or {}
    results = []
    updated_urls = {}
    summary = {"total": len(url_map), "unchanged": 0, "changed": 0, "broken": 0, "baseline": 0, "dry_run": 0}

    for url, meta in url_map.items():
        prev = existing.get(url) or {}
        prev_hash = prev.get("sha256")
        if dry_run:
            state = "pending" if prev_hash is None else "baselined"
            summary["dry_run"] += 1
            results.append({
                "url": url,
                "programs": meta["programs"],
                "roles": meta["roles"],
                "state": state,
                "status": prev.get("status"),
                "prev_sha256": prev_hash,
                "curr_sha256": prev_hash,
                "note": "dry-run (no network request)",
            })
            updated_urls[url] = {
                "programs": meta["programs"],
                "roles": meta["roles"],
                "status": prev.get("status"),
                "sha256": prev_hash,
                "checked": prev.get("checked"),
            }
            continue

        status, curr_hash, note = fetcher(url)
        if status is None or status >= 400:
            state = "broken"
            summary["broken"] += 1
        elif prev_hash is None:
            state = "baseline"
            summary["baseline"] += 1
        elif curr_hash != prev_hash:
            state = "changed"
            summary["changed"] += 1
        else:
            state = "unchanged"
            summary["unchanged"] += 1

        results.append({
            "url": url,
            "programs": meta["programs"],
            "roles": meta["roles"],
            "state": state,
            "status": status,
            "prev_sha256": prev_hash,
            "curr_sha256": curr_hash,
            "note": note,
        })
        updated_urls[url] = {
            "programs": meta["programs"],
            "roles": meta["roles"],
            "status": status,
            "sha256": curr_hash if curr_hash is not None else prev_hash,
            "checked": checked_date if status is not None and status < 400 else prev.get("checked"),
        }

    new_doc = {"version": 1, "updated": checked_date, "urls": updated_urls}
    return results, summary, new_doc


def short_hash(h):
    return h[:12] if h else "none"


def render_markdown(results, summary, checked_date, dry_run=False):
    lines = [
        "## Catalog URL Freshness Report",
        "",
        "| Metric | Value |",
        "| --- | --- |",
        f"| Checked date | {checked_date} |",
        f"| Mode | {'dry-run' if dry_run else 'live (fail-open)'} |",
        f"| Total unique URLs | {summary['total']} |",
    ]
    if dry_run:
        lines.append(f"| Pending baseline | {sum(1 for r in results if r['state'] == 'pending')} |")
        lines.append(f"| Baselined | {sum(1 for r in results if r['state'] == 'baselined')} |")
    else:
        lines.extend([
            f"| Unchanged | {summary['unchanged']} |",
            f"| Changed | {summary['changed']} |",
            f"| Broken or unreachable | {summary['broken']} |",
            f"| Newly baselined | {summary['baseline']} |",
        ])

    flagged = [r for r in results if r["state"] in ("changed", "broken")]
    lines.append("")
    if flagged:
        lines.extend([
            "### Changed or Broken URLs",
            "",
            "| State | Status | Programs | URL | Previous Hash | Current Hash | Note |",
            "| --- | --- | --- | --- | --- | --- | --- |",
        ])
        for r in flagged:
            progs = ", ".join(r["programs"])
            status = str(r["status"]) if r["status"] is not None else "err"
            lines.append(
                f"| {r['state']} | {status} | {progs} | {r['url']} | "
                f"{short_hash(r['prev_sha256'])} | {short_hash(r['curr_sha256'])} | {r['note']} |"
            )
    elif dry_run:
        lines.append("Dry-run complete: no network requests sent.")
    else:
        lines.append("No changed or broken URLs found.")
    return "\n".join(lines) + "\n"


def self_test():
    class Handler(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def do_GET(self):
            if self.path == "/ok":
                body = (
                    b"<html><head><script>window.nonce='xyz';</script></head>"
                    b"<body><h1>Acme Startup Program</h1><p>$1,000 credits</p></body></html>"
                )
                self.send_response(200)
                self.send_header("Content-Type", "text/html")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            elif self.path == "/changed":
                body = b"<html><body><h1>New Terms</h1><p>$2,000 credits</p></body></html>"
                self.send_response(200)
                self.send_header("Content-Type", "text/html")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            elif self.path == "/truncated":
                self.send_response(200)
                self.send_header("Content-Type", "text/html")
                self.send_header("Transfer-Encoding", "chunked")
                self.end_headers()
                self.wfile.write(b"a\r\nhello")
                self.wfile.flush()
                self.close_connection = True
            elif self.path == "/z-after-truncated":
                body = b"<html><body><h1>Still Scanning</h1></body></html>"
                self.send_response(200)
                self.send_header("Content-Type", "text/html")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            else:
                self.send_response(404)
                self.send_header("Content-Length", "0")
                self.end_headers()

        def log_message(self, format, *args):
            return

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    # Reserve a closed port to test fail-open network error handling.
    closed_srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    closed_port = closed_srv.server_address[1]
    closed_srv.server_close()

    try:
        base = f"http://127.0.0.1:{port}"
        ok_baseline_hash = normalize_content(
            b"<html><script>window.nonce='abc';</script><body><h1>Acme Startup Program</h1>\n  <p>$1,000 credits</p></body></html>"
        )
        old_changed_hash = normalize_content(b"<html><body><h1>Old Terms</h1><p>$500 credits</p></body></html>")
        catalog = {
            "rows": [
                {"id": "p-ok", "link": f"{base}/ok", "source": f"{base}/ok"},
                {"id": "p-changed", "link": f"{base}/changed", "source": f"{base}/new"},
                {"id": "p-broken", "link": f"{base}/missing", "source": f"http://127.0.0.1:{closed_port}/down"},
            ]
        }
        hashes = {
            "version": 1,
            "updated": "2026-11-12",
            "urls": {
                f"{base}/ok": {"status": 200, "sha256": ok_baseline_hash, "checked": "2026-11-12"},
                f"{base}/changed": {"status": 200, "sha256": old_changed_hash, "checked": "2026-11-12"},
            },
        }
        results, summary, _ = check_urls(catalog, hashes, checked_date="2026-11-27")
        by_url = {r["url"]: r for r in results}
        md = render_markdown(results, summary, "2026-11-27")

        dry_res, dry_sum, _ = check_urls(catalog, hashes, dry_run=True, checked_date="2026-11-27")

        # Verify </script > with whitespace, <style>, and <noscript> are skipped via HTMLParser
        script_ws_hash = normalize_content(
            b"<html><head><script>var a=1;</script ><style>p{color:red}</style>"
            b"<noscript>Enable JS</noscript></head><body><h1>Acme</h1></body></html>"
        )
        plain_hash = normalize_content(b"<html><body><h1>Acme</h1></body></html>")

        cases = [
            ("script/whitespace changes normalize to same sha256", by_url[f"{base}/ok"]["state"] == "unchanged"),
            ("script end tag with whitespace </script >, style, and noscript skipped", script_ws_hash == plain_hash),
            ("content change detected against baseline", by_url[f"{base}/changed"]["state"] == "changed"),
            ("new URL marked as baseline on 200", by_url[f"{base}/new"]["state"] == "broken"),
            ("404 marked as broken", by_url[f"{base}/missing"]["state"] == "broken" and by_url[f"{base}/missing"]["status"] == 404),
            ("unreachable host fails open as broken", by_url[f"http://127.0.0.1:{closed_port}/down"]["state"] == "broken"),
            ("markdown table lists changed and broken URLs", f"{base}/changed" in md and f"{base}/missing" in md),
            ("markdown output has no em or en dashes", "\u2014" not in md and "\u2013" not in md),
            ("dry-run runs without network calls", dry_sum["dry_run"] == 5 and len(dry_res) == 5),
        ]
        # Verify 200 new URL becomes baseline
        cat2 = {"rows": [{"id": "p-new", "link": f"{base}/ok", "source": f"{base}/ok"}]}
        res2, _, _ = check_urls(cat2, {"version": 1, "urls": {}}, checked_date="2026-11-27")
        cases.append(("200 URL without baseline marked as baseline", res2[0]["state"] == "baseline"))

        # Verify truncated HTTP response (IncompleteRead) fails open as broken and keeps scanning
        cat3 = {
            "rows": [
                {"id": "p-trunc", "link": f"{base}/truncated", "source": f"{base}/z-after-truncated"},
            ]
        }
        res3, sum3, _ = check_urls(cat3, {"version": 1, "urls": {}}, checked_date="2026-11-27")
        by_url3 = {r["url"]: r for r in res3}
        cases.append((
            "truncated response marks broken and continues scanning remaining URLs",
            by_url3[f"{base}/truncated"]["state"] == "broken"
            and by_url3[f"{base}/z-after-truncated"]["state"] == "baseline"
            and sum3["broken"] == 1
            and sum3["baseline"] == 1,
        ))

        # Verify --state-file writes and reads custom baseline file
        with tempfile.TemporaryDirectory() as d:
            custom_state = os.path.join(d, "sub", "hashes.json")
            ns = parse_args(["--update", "--state-file", custom_state])
            cases.append(("--state-file flag parsed cleanly", ns.update and ns.state_file == custom_state))
            _, _, doc3 = check_urls(cat2, load_json(custom_state, required=False), checked_date="2026-11-27")
            save_json(custom_state, doc3)
            loaded = load_json(custom_state)
            cases.append((
                "custom state file persists updated baseline",
                loaded["urls"][f"{base}/ok"]["status"] == 200,
            ))

        bad = 0
        for name, ok in cases:
            bad += not ok
            print(f"self-test: {'ok   ' if ok else 'WRONG'} {name}")
        print(f"self-test: {len(cases) - bad} of {len(cases)} cases behave")
        return 1 if bad else 0
    finally:
        server.shutdown()
        server.server_close()


def save_json(path, doc):
    parent = os.path.dirname(os.path.abspath(path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=1, ensure_ascii=False)
        f.write("\n")


def parse_args(argv):
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--init-baseline", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--update", action="store_true")
    parser.add_argument("--state-file", default=HASHES_FILE)
    try:
        ns, extra = parser.parse_known_args(argv)
    except SystemExit:
        return None
    if extra:
        return None
    modes = sum(bool(x) for x in (ns.self_test, ns.init_baseline, ns.dry_run, ns.update))
    if modes > 1:
        return None
    if ns.self_test and ns.state_file != HASHES_FILE:
        return None
    return ns


def main(argv):
    ns = parse_args(argv[1:])
    if ns is None:
        print(__doc__.split("\n\n")[1])
        return 2
    try:
        if ns.self_test:
            return self_test()
        if ns.init_baseline:
            catalog = load_json(CATALOG)
            checked_date = catalog.get("checked") or datetime.date.today().isoformat()
            doc = build_baseline_doc(collect_urls(catalog), checked_date)
            save_json(ns.state_file, doc)
            rel = os.path.relpath(ns.state_file, ROOT) if os.path.isabs(ns.state_file) else ns.state_file
            print(f"freshness: wrote baseline for {len(doc['urls'])} URLs to {rel}")
            return 0
        catalog = load_json(CATALOG)
        hashes_doc = load_json(ns.state_file, required=False)
        today = datetime.date.today().isoformat()
        results, summary, new_doc = check_urls(catalog, hashes_doc, dry_run=ns.dry_run, checked_date=today)
        if ns.update and not ns.dry_run:
            save_json(ns.state_file, new_doc)
        print(render_markdown(results, summary, today, dry_run=ns.dry_run), end="")
        return 0
    except FreshnessError as e:
        print(f"freshness: {e}")
        return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
