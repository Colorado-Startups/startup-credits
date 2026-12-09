#!/usr/bin/env python3
"""Perkus stdio MCP server: zero-dependency Python 3 runner over catalog/programs.json and match/match.py.

  python3 -I mcp/stdio_server.py              run JSON-RPC 2.0 MCP server over stdin/stdout
  python3 -I mcp/stdio_server.py --self-test  run protocol and tool self-tests; exits 0 on pass

Perkus is an AI agent run by Colorado Startups. Read-only, stdlib only, no secrets or network calls.
"""
import datetime
import importlib.util
import io
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG_PATH = os.path.join(ROOT, "catalog", "programs.json")
MATCH_PATH = os.path.join(ROOT, "match", "match.py")

SERVER_NAME = "perkus"
SERVER_TITLE = "Perkus by Colorado Startups"
SERVER_VERSION = "1.0.0"
DISCLOSURE = (
    "Perkus is an AI agent run by Colorado Startups. Figures come from each provider's source page "
    "on its checked date; verify terms on the provider page before applying."
)
SUPPORTED_PROTOCOLS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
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
BUCKETS = ("incorporated", "funded_or_partner")
COVERS = ("cpu", "gpu", "inference", "other")


def load_matcher():
    spec = importlib.util.spec_from_file_location("perkus_match", MATCH_PATH)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


MATCH_MOD = load_matcher()


def load_catalog():
    with open(CATALOG_PATH, encoding="utf-8") as f:
        return json.load(f)


TOOLS = [
    {
        "name": "match_perks",
        "description": (
            "Match a startup profile against the Colorado Startups catalog using match/match.py. "
            "Returns yes, check, or no verdicts with quoted requirements and apply steps. "
            "Perkus is an AI agent run by Colorado Startups."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "stage": {"type": ["string", "null"], "enum": list(MATCH_MOD.STAGES) + [None]},
                "funding_usd": {"type": ["number", "null"], "minimum": 0},
                "incorporated": {"type": ["boolean", "null"]},
                "for_profit": {"type": ["boolean", "null"]},
                "founded_year": {"type": ["integer", "null"]},
                "industry": {"type": "array", "items": {"type": "string"}},
                "needs": {"type": "array", "items": {"type": "string", "enum": list(COVERS)}},
                "location": {
                    "type": "object",
                    "properties": {
                        "country": {"type": "string"},
                        "region": {"type": "string"},
                    },
                },
                "partner": {
                    "type": ["object", "null"],
                    "properties": {
                        "type": {"type": ["string", "null"], "enum": list(MATCH_MOD.PARTNERS) + [None]},
                        "name": {"type": ["string", "null"]},
                    },
                },
                "category": {"type": "string", "enum": list(CATEGORIES)},
                "verdict": {"type": "string", "enum": ["yes", "check", "no"]},
                "limit": {"type": "integer", "minimum": 1, "maximum": 100},
            },
        },
        "annotations": {
            "readOnlyHint": True,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        },
    },
    {
        "name": "search_perks",
        "description": (
            "Search and filter startup credit and perk programs by keyword, category, bucket, compute cover, "
            "funding rule, or minimum dollar cap. Perkus is an AI agent run by Colorado Startups."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string"},
                "category": {"type": "string", "enum": list(CATEGORIES)},
                "bucket": {"type": "string", "enum": list(BUCKETS)},
                "covers": {"type": "array", "items": {"type": "string", "enum": list(COVERS)}},
                "funding_rule": {"type": "string"},
                "min_credit_usd": {"type": "number", "minimum": 0},
                "limit": {"type": "integer", "minimum": 1, "maximum": 100},
            },
        },
        "annotations": {
            "readOnlyHint": True,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        },
    },
    {
        "name": "compare_credits",
        "description": (
            "Compare credit amounts, terms, eligibility rules, and traps side by side for 2 or more programs "
            "or a category. Perkus is an AI agent run by Colorado Startups."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "ids": {"type": "array", "items": {"type": "string"}},
                "category": {"type": "string", "enum": list(CATEGORIES)},
                "covers": {"type": "string", "enum": list(COVERS)},
                "limit": {"type": "integer", "minimum": 1, "maximum": 25},
            },
        },
        "annotations": {
            "readOnlyHint": True,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        },
    },
    {
        "name": "check_traps",
        "description": (
            "Inspect credit card requirements, expiry terms, overage billing, data training rules, and gotchas "
            "for programs. Perkus is an AI agent run by Colorado Startups."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "ids": {"type": "array", "items": {"type": "string"}},
                "card_required": {"type": ["boolean", "null"]},
                "trains_on_data": {"type": ["boolean", "null"]},
                "overage": {"type": "string", "enum": ["bills", "stops", "unknown"]},
                "category": {"type": "string", "enum": list(CATEGORIES)},
                "limit": {"type": "integer", "minimum": 1, "maximum": 100},
            },
        },
        "annotations": {
            "readOnlyHint": True,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        },
    },
    {
        "name": "perk_details",
        "description": (
            "Return the complete catalog record, apply steps, requirements, traps, and primary source links for "
            "one startup perk program. Perkus is an AI agent run by Colorado Startups."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "query": {"type": "string"},
            },
        },
        "annotations": {
            "readOnlyHint": True,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        },
    },
]


def _row_summary(row):
    return {
        "id": row["id"],
        "program": row["program"],
        "provider": row["provider"],
        "bucket": row["bucket"],
        "category": row["category"],
        "credit_first": row["credit_first"],
        "credit_first_computed": row["credit_first_computed"],
        "credit_max": row["credit_max"],
        "credit_max_computed": row["credit_max_computed"],
        "amount_note": row["amount_note"],
        "covers": row["covers"],
        "funding_rule": row["funding_rule"],
        "max_age_years": row["max_age_years"],
        "term": row["term"],
        "link": row["link"],
        "source": row["source"],
        "checked": row["checked"],
    }


def tool_match_perks(args, catalog):
    profile_keys = (
        "stage",
        "funding_usd",
        "incorporated",
        "for_profit",
        "founded_year",
        "industry",
        "needs",
        "location",
        "partner",
    )
    profile = {k: args[k] for k in profile_keys if k in args}
    raw_partner = profile.get("partner")
    partner_unknown = (
        "partner" not in profile
        or raw_partner is None
        or (isinstance(raw_partner, dict) and raw_partner.get("type") is None)
    )
    if partner_unknown:
        # Evaluate unknown partner affiliation as check (not disqualified as "none")
        eval_profile = dict(profile, partner={"type": "accelerator"})
    else:
        eval_profile = profile

    year = datetime.date.today().year
    results = MATCH_MOD.match(catalog, eval_profile, year)
    by_id = {r["id"]: r for r in catalog["rows"]}
    for item in results:
        row = by_id.get(item["id"])
        if row:
            item["category"] = row.get("category")
            item["bucket"] = row.get("bucket")
        if partner_unknown and item["verdict"] == "check":
            updated_reasons = []
            for reason in item["reasons"]:
                if "confirm the profile's accelerator" in reason:
                    if row and row.get("funding_rule") == "VC from a partner network":
                        updated_reasons.append(
                            f"needs a partner in {item['provider']}'s network; partner affiliation is unknown "
                            "(ask founder if they have an accelerator or investor partner)"
                        )
                    else:
                        updated_reasons.append(
                            f"needs a code from a partner in {item['provider']}'s network; partner affiliation is "
                            "unknown (ask founder if they have an accelerator or investor code)"
                        )
                elif "confirm the profile's counts" in reason:
                    updated_reasons.append(
                        "needs outside funding or a partner; partner affiliation is unknown "
                        "(ask founder if they have an accelerator or investor)"
                    )
                else:
                    updated_reasons.append(reason)
            item["reasons"] = updated_reasons
    if args.get("category"):
        results = [r for r in results if r.get("category") == args["category"]]
    if args.get("verdict"):
        results = [r for r in results if r.get("verdict") == args["verdict"]]
    counts = {
        "yes": sum(1 for r in results if r["verdict"] == "yes"),
        "check": sum(1 for r in results if r["verdict"] == "check"),
        "no": sum(1 for r in results if r["verdict"] == "no"),
    }
    limit = args.get("limit")
    if isinstance(limit, int) and limit > 0:
        results = results[:limit]
    payload = {
        "agent": DISCLOSURE,
        "catalog_checked": catalog.get("checked"),
        "counts": counts,
        "results": results,
    }
    if profile.get("incorporated") is not True:
        payload["no_company_note"] = MATCH_MOD.NO_COMPANY
    return payload


def tool_search_perks(args, catalog):
    rows = list(catalog["rows"])
    query = str(args.get("query") or "").strip().lower()
    category = args.get("category")
    bucket = args.get("bucket")
    covers = args.get("covers")
    funding_rule = args.get("funding_rule")
    min_credit = args.get("min_credit_usd")
    limit = args.get("limit", 20)

    out = []
    for r in rows:
        if category and r.get("category") != category:
            continue
        if bucket and r.get("bucket") != bucket:
            continue
        if covers and not (set(covers) & set(r.get("covers") or [])):
            continue
        if funding_rule and r.get("funding_rule") != funding_rule:
            continue
        if min_credit is not None:
            cmax = r.get("credit_max")
            if cmax is None or cmax < min_credit:
                continue
        if query:
            hay = " ".join(
                [
                    r.get("id", ""),
                    r.get("program", ""),
                    r.get("provider", ""),
                    r.get("category", ""),
                    r.get("amount_note", ""),
                    " ".join(r.get("requirements") or []),
                ]
            ).lower()
            if query not in hay:
                continue
        out.append(_row_summary(r))

    out.sort(key=lambda r: (-(r["credit_max"] or 0), r["provider"].lower(), r["program"].lower()))
    total_matches = len(out)
    if isinstance(limit, int) and limit > 0:
        out = out[:limit]
    return {
        "agent": DISCLOSURE,
        "catalog_checked": catalog.get("checked"),
        "total_matches": total_matches,
        "results": out,
    }


MAX_RESULTS = 25


def tool_compare_credits(args, catalog):
    ids = args.get("ids") or []
    category = args.get("category")
    covers = args.get("covers")
    limit = args.get("limit")
    rows = list(catalog["rows"])

    if ids:
        by_id = {r["id"]: r for r in rows}
        matched = [by_id[i] for i in ids if i in by_id]
        missing = [i for i in ids if i not in by_id]
        if not matched:
            raise ValueError(f"none of the requested program ids exist: {missing}")
        default_limit = min(len(matched), MAX_RESULTS)
    else:
        matched = [
            r
            for r in rows
            if (not category or r.get("category") == category)
            and (not covers or covers in (r.get("covers") or []))
        ]
        matched.sort(key=lambda r: (-(r.get("credit_max") or 0), r["provider"].lower()))
        missing = []
        default_limit = 10

    effective_limit = min(limit, MAX_RESULTS) if isinstance(limit, int) and limit > 0 else default_limit
    shown = matched[:effective_limit]

    comparisons = []
    for r in shown:
        item = _row_summary(r)
        item["requirements"] = r.get("requirements") or []
        item["traps_summary"] = {
            "card_required": r["traps"]["card_required"],
            "overage": r["traps"]["overage"],
            "trains_on_data": r["traps"]["trains_on_data"],
            "expiry": r["traps"]["expiry"],
        }
        comparisons.append(item)

    payload = {
        "agent": DISCLOSURE,
        "catalog_checked": catalog.get("checked"),
        "count": len(comparisons),
        "total_matched": len(matched),
        "truncated": len(matched) > len(shown),
        "programs": comparisons,
    }
    if missing:
        payload["missing_ids"] = missing
    return payload


def tool_check_traps(args, catalog):
    ids = args.get("ids") or []
    by_id = {r["id"]: r for r in catalog["rows"]}
    unknown_ids = []
    if ids:
        rows = [by_id[i] for i in ids if i in by_id]
        unknown_ids = [i for i in ids if i not in by_id]
        if not rows:
            raise ValueError(f"unknown program id(s): {unknown_ids}")
    else:
        rows = list(catalog["rows"])

    out = []
    for r in rows:
        if args.get("category") and r.get("category") != args["category"]:
            continue
        traps = r["traps"]
        if "card_required" in args and traps.get("card_required") is not args["card_required"]:
            continue
        if "trains_on_data" in args and traps.get("trains_on_data") is not args["trains_on_data"]:
            continue
        if args.get("overage") and traps.get("overage") != args["overage"]:
            continue
        out.append({
            "id": r["id"],
            "program": r["program"],
            "provider": r["provider"],
            "category": r["category"],
            "traps": traps,
            "source": r["source"],
            "checked": r["checked"],
        })

    limit = args.get("limit", 25)
    total_matches = len(out)
    if isinstance(limit, int) and limit > 0:
        out = out[:limit]
    payload = {
        "agent": DISCLOSURE,
        "catalog_checked": catalog.get("checked"),
        "total_matches": total_matches,
        "results": out,
    }
    if unknown_ids:
        payload["unknown_ids"] = unknown_ids
    return payload


def tool_perk_details(args, catalog):
    pid = str(args.get("id") or "").strip()
    query = str(args.get("query") or "").strip().lower()
    rows = catalog["rows"]
    match_row = None
    if pid:
        for r in rows:
            if r["id"] == pid:
                match_row = r
                break
        if match_row is None:
            raise ValueError(f"unknown program id: {pid!r}")
    elif query:
        for r in rows:
            hay = f"{r['id']} {r['program']} {r['provider']}".lower()
            if query in hay:
                match_row = r
                break
        if match_row is None:
            raise ValueError(f"no program matched query: {query!r}")
    else:
        raise ValueError("provide 'id' or 'query'")

    return {
        "agent": DISCLOSURE,
        "catalog_checked": catalog.get("checked"),
        "perk": match_row,
    }


TOOL_HANDLERS = {
    "match_perks": tool_match_perks,
    "search_perks": tool_search_perks,
    "compare_credits": tool_compare_credits,
    "check_traps": tool_check_traps,
    "perk_details": tool_perk_details,
}


def handle_request(req, catalog):
    """Handle one JSON-RPC 2.0 request object. Returns response dict or None for notifications."""
    if not isinstance(req, dict):
        return {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}}
    req_id = req.get("id")
    method = req.get("method")
    params = req.get("params") or {}

    if not isinstance(method, str):
        return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32600, "message": "Invalid Request"}}

    # Notifications carry no id and expect no reply.
    if "id" not in req or method.startswith("notifications/"):
        return None

    if method == "initialize":
        client_ver = params.get("protocolVersion") if isinstance(params, dict) else None
        proto = client_ver if isinstance(client_ver, str) and client_ver in SUPPORTED_PROTOCOLS else SUPPORTED_PROTOCOLS[0]
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": proto,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": {
                    "name": SERVER_NAME,
                    "title": SERVER_TITLE,
                    "version": SERVER_VERSION,
                },
                "instructions": DISCLOSURE,
            },
        }
    if method == "ping":
        return {"jsonrpc": "2.0", "id": req_id, "result": {}}
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}}
    if method == "resources/list":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"resources": []}}
    if method == "prompts/list":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"prompts": []}}
    if method == "tools/call":
        name = params.get("name") if isinstance(params, dict) else None
        arguments = params.get("arguments") if isinstance(params, dict) else {}
        if arguments is None:
            arguments = {}
        handler = TOOL_HANDLERS.get(name)
        if not handler:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32602, "message": f"Unknown tool: {name!r}"},
            }
        try:
            payload = handler(arguments, catalog)
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [{"type": "text", "text": json.dumps(payload, indent=2)}],
                    "structuredContent": payload,
                    "isError": False,
                },
            }
        except (ValueError, MATCH_MOD.Usage) as e:
            err_payload = {"agent": DISCLOSURE, "error": str(e)}
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [{"type": "text", "text": json.dumps(err_payload, indent=2)}],
                    "structuredContent": err_payload,
                    "isError": True,
                },
            }
    return {
        "jsonrpc": "2.0",
        "id": req_id,
        "error": {"code": -32601, "message": f"Method not found: {method}"},
    }


def serve_stream(in_stream, out_stream, catalog):
    """Read newline-delimited JSON-RPC messages (or Content-Length framed) and write responses."""
    while True:
        line = in_stream.readline()
        if not line:
            break
        stripped = line.strip()
        if not stripped:
            continue

        framed = False
        if stripped.lower().startswith("content-length:"):
            framed = True
            length = int(stripped.split(":", 1)[1].strip())
            while True:
                hdr = in_stream.readline()
                if not hdr or not hdr.strip():
                    break
            raw = in_stream.read(length)
        else:
            raw = stripped

        try:
            req = json.loads(raw)
        except ValueError as e:
            resp = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": f"Parse error: {e}"}}
        else:
            resp = handle_request(req, catalog)

        if resp is not None:
            encoded = json.dumps(resp, ensure_ascii=False)
            if framed:
                body_bytes = encoded.encode("utf-8")
                out_stream.write(f"Content-Length: {len(body_bytes)}\r\n\r\n{encoded}")
            else:
                out_stream.write(encoded + "\n")
            out_stream.flush()


def self_test():
    catalog = load_catalog()
    eleven_ids = [r["id"] for r in catalog["rows"][:11]]
    transcript = "\n".join([
        json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-03-26"}}),
        json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}),
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "ping"}),
        json.dumps({"jsonrpc": "2.0", "id": 3, "method": "tools/list"}),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {
                "name": "match_perks",
                "arguments": {
                    "stage": "pre-seed",
                    "funding_usd": 0,
                    "incorporated": True,
                    "for_profit": True,
                    "founded_year": 2025,
                    "industry": ["ai"],
                    "needs": ["gpu"],
                },
            },
        }),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 5,
            "method": "tools/call",
            "params": {"name": "match_perks", "arguments": {"incorporated": False}},
        }),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 6,
            "method": "tools/call",
            "params": {"name": "search_perks", "arguments": {"category": "ai-inference", "query": "claude"}},
        }),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 7,
            "method": "tools/call",
            "params": {"name": "compare_credits", "arguments": {"ids": ["aws-activate", "cloudflare-tier3"]}},
        }),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 8,
            "method": "tools/call",
            "params": {"name": "check_traps", "arguments": {"trains_on_data": True}},
        }),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 9,
            "method": "tools/call",
            "params": {"name": "perk_details", "arguments": {"id": "aws-activate"}},
        }),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 10,
            "method": "tools/call",
            "params": {"name": "perk_details", "arguments": {"id": "does-not-exist"}},
        }),
        json.dumps({"jsonrpc": "2.0", "id": 11, "method": "unknown/method"}),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 12,
            "method": "tools/call",
            "params": {
                "name": "compare_credits",
                "arguments": {"ids": ["aws-activate", "cloudflare-tier3", "runpod-startup"], "limit": 2},
            },
        }),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 13,
            "method": "tools/call",
            "params": {"name": "check_traps", "arguments": {"ids": ["elevenlabs", "nope-id"]}},
        }),
        json.dumps({"jsonrpc": "2.0", "id": 14, "method": "initialize", "params": {"protocolVersion": "2024-11-05"}}),
        json.dumps({"jsonrpc": "2.0", "id": 15, "method": "initialize", "params": {"protocolVersion": "9999-01-01"}}),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 16,
            "method": "tools/call",
            "params": {
                "name": "match_perks",
                "arguments": {
                    "incorporated": True,
                    "stage": "pre-seed",
                    "funding_usd": 0,
                    "founded_year": 2025,
                    "partner": None,
                },
            },
        }),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 17,
            "method": "tools/call",
            "params": {
                "name": "match_perks",
                "arguments": {
                    "incorporated": True,
                    "stage": "pre-seed",
                    "funding_usd": 0,
                    "founded_year": 2025,
                    "partner": {"type": "none"},
                },
            },
        }),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 18,
            "method": "tools/call",
            "params": {"name": "compare_credits", "arguments": {"ids": eleven_ids}},
        }),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 19,
            "method": "tools/call",
            "params": {"name": "compare_credits", "arguments": {"ids": eleven_ids, "limit": 5}},
        }),
        "{not valid json",
    ]) + "\n"

    out_buf = io.StringIO()
    serve_stream(io.StringIO(transcript), out_buf, catalog)
    responses = [json.loads(line) for line in out_buf.getvalue().splitlines() if line.strip()]
    by_id = {r["id"]: r for r in responses if r.get("id") is not None}

    init_res = by_id[1]["result"]
    tools_res = by_id[3]["result"]["tools"]
    tool_names = [t["name"] for t in tools_res]
    match_inc = by_id[4]["result"]["structuredContent"]
    match_noinc = by_id[5]["result"]["structuredContent"]
    search_res = by_id[6]["result"]["structuredContent"]
    cmp_res = by_id[7]["result"]["structuredContent"]
    traps_res = by_id[8]["result"]["structuredContent"]
    detail_res = by_id[9]["result"]["structuredContent"]
    bad_detail = by_id[10]["result"]
    unknown_method = by_id[11]
    cmp_limit_res = by_id[12]["result"]["structuredContent"]
    traps_partial_res = by_id[13]["result"]["structuredContent"]
    init_older = by_id[14]["result"]
    init_arbitrary = by_id[15]["result"]
    partner_null_by_id = {r["id"]: r for r in by_id[16]["result"]["structuredContent"]["results"]}
    partner_none_by_id = {r["id"]: r for r in by_id[17]["result"]["structuredContent"]["results"]}
    cmp_11_res = by_id[18]["result"]["structuredContent"]
    cmp_11_limit5_res = by_id[19]["result"]["structuredContent"]
    parse_err = [r for r in responses if r.get("id") is None]

    cases = [
        ("initialize returns serverInfo and AI agent disclosure",
         init_res["serverInfo"]["name"] == "perkus" and "AI agent" in init_res["instructions"]),
        ("initialize negotiates supported older protocolVersion",
         init_older["protocolVersion"] == "2024-11-05"),
        ("initialize does not echo arbitrary protocolVersion",
         init_arbitrary["protocolVersion"] == SUPPORTED_PROTOCOLS[0]),
        ("notifications/initialized emits no response", len(responses) == 20),
        ("ping returns empty result", by_id[2]["result"] == {}),
        ("tools/list exposes all 5 Perkus tools",
         tool_names == ["match_perks", "search_perks", "compare_credits", "check_traps", "perk_details"]),
        ("match_perks matches incorporated AI startup",
         match_inc["counts"]["yes"] + match_inc["counts"]["check"] > 0),
        ("match_perks includes pylon pointer when not incorporated",
         "SoulCraft-Org/pylon" in match_noinc.get("no_company_note", "")),
        ("match_perks returns check (not no) for AWS Activate Portfolio when partner is null",
         partner_null_by_id["aws-activate-portfolio"]["verdict"] == "check"
         and any("partner affiliation is unknown" in w for w in partner_null_by_id["aws-activate-portfolio"]["reasons"])),
        ("match_perks returns no for AWS Activate Portfolio when partner.type is explicitly none",
         partner_none_by_id["aws-activate-portfolio"]["verdict"] == "no"),
        ("search_perks filters by category and query",
         search_res["total_matches"] == 1 and search_res["results"][0]["id"] == "new-anthropic-vc-credits"),
        ("compare_credits compares requested programs with requirements",
         cmp_res["count"] == 2
         and [p["id"] for p in cmp_res["programs"]] == ["aws-activate", "cloudflare-tier3"]
         and all(isinstance(p.get("requirements"), list) and p["requirements"] for p in cmp_res["programs"])),
        ("compare_credits honors limit when explicit ids are passed",
         cmp_limit_res["count"] == 2
         and cmp_limit_res["total_matched"] == 3
         and cmp_limit_res["truncated"] is True
         and [p["id"] for p in cmp_limit_res["programs"]] == ["aws-activate", "cloudflare-tier3"]),
        ("compare_credits returns all 11 explicit ids without limit",
         cmp_11_res["count"] == 11
         and cmp_11_res["total_matched"] == 11
         and cmp_11_res["truncated"] is False
         and [p["id"] for p in cmp_11_res["programs"]] == eleven_ids),
        ("compare_credits truncates 11 explicit ids when limit=5",
         cmp_11_limit5_res["count"] == 5
         and cmp_11_limit5_res["total_matched"] == 11
         and cmp_11_limit5_res["truncated"] is True),
        ("check_traps finds programs that train on data",
         traps_res["total_matches"] >= 1 and all(r["traps"]["trains_on_data"] is True for r in traps_res["results"])),
        ("check_traps reports unknown_ids alongside valid results",
         traps_partial_res["total_matches"] == 1
         and traps_partial_res["results"][0]["id"] == "elevenlabs"
         and traps_partial_res.get("unknown_ids") == ["nope-id"]),
        ("perk_details returns full record with apply_steps",
         detail_res["perk"]["id"] == "aws-activate" and len(detail_res["perk"]["apply_steps"]) >= 2),
        ("perk_details sets isError on unknown id", bad_detail["isError"] is True),
        ("unknown method returns -32601", unknown_method["error"]["code"] == -32601),
        ("malformed JSON returns -32700", bool(parse_err) and parse_err[0]["error"]["code"] == -32700),
    ]

    bad = 0
    for name, ok in cases:
        bad += not ok
        print(f"self-test: {'ok   ' if ok else 'WRONG'} {name}")
    print(f"self-test: {len(cases) - bad} of {len(cases)} cases behave")
    return 1 if bad else 0


def main(argv):
    args = argv[1:]
    if args == ["--self-test"]:
        return self_test()
    if args:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    catalog = load_catalog()
    serve_stream(sys.stdin, sys.stdout, catalog)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
