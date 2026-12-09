## What changed

| File or area | Change | Metric: before -> after |
| --- | --- | --- |
| `path/or/area` | one line | 0 -> 0 |

**Why:** one line, citing the first-party source page or issue.

## Checks run

| Command | Result |
| --- | --- |
| `python3 -I tools/checks.py --self-test` | PASS |
| `python3 -I tools/checks.py` | PASS |
| `python3 -I catalog/check.py --self-test` | PASS |
| `python3 -I catalog/check.py` | PASS |
| `python3 -I match/match.py --self-test` | PASS |
| `python3 -I match/match.py --check-catalog` | PASS |
| `python3 -I scripts/freshness.py --self-test` | PASS |
| `python3 -I scripts/export_bundle.py --check` | PASS |
| `python3 -I mcp/stdio_server.py --self-test` | PASS |

## How to reverse

One line: what to revert or delete.

## Checklist

- [ ] No secrets, tokens, emails, `cs_*` keys, or `evidence` fields in any file
- [ ] Zero em dashes and zero en dashes in any file
- [ ] `dist/perks.json` rebuilt via `python3 -I scripts/export_bundle.py` if `catalog/programs.json` changed
- [ ] Every commit signed off with `git commit -s`
- [ ] **Perkus** disclosed as an AI agent run by Colorado Startups wherever touched

Fixes #
