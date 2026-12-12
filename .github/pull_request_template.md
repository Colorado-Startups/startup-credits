## What changed

| File or area | Change | Metric: before -> after |
| --- | --- | --- |
| `path/or/area` | one line | 0 -> 0 |

**Why:** one line, citing the first-party source page or issue.

## Checks run

| Command | Result |
| --- | --- |
| `node tools/checks.ts --self-test` | PASS |
| `node tools/checks.ts` | PASS |
| `npx tsc --noEmit` | PASS |
| `node catalog/check.ts --self-test` | PASS |
| `node catalog/check.ts` | PASS |
| `node match/match.ts --self-test` | PASS |
| `node match/match.ts --check-catalog` | PASS |
| `node scripts/freshness.ts --self-test` | PASS |
| `node scripts/export_bundle.ts --check` | PASS |
| `node mcp/stdio_server.ts --self-test` | PASS |

## How to reverse

One line: what to revert or delete.

## Checklist

- [ ] No secrets, tokens, emails, `cs_*` keys, or `evidence` fields in any file
- [ ] Zero em dashes and zero en dashes in any file
- [ ] `dist/perks.json` rebuilt via `node scripts/export_bundle.ts` if `catalog/programs.json` changed
- [ ] Every commit signed off with `git commit -s`
- [ ] **Perkus** disclosed as an AI agent run by Colorado Startups wherever touched

Fixes #
