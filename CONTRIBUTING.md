# Contributing

Thank you for keeping Colorado Startups' catalog accurate. Every change follows one path.

Tracking: [Project Board #16](https://github.com/orgs/Colorado-Startups/projects/16)

```mermaid
flowchart LR
  Issue["Issue form (submit, update, bug)"] --> Branch["Branch off main"]
  Branch --> Edit["Edit catalog or code"]
  Edit --> Check["Run local checks + export bundle"]
  Check --> Sign["git commit -s"]
  Sign --> PR["Open PR -> CI + AI review -> Merge"]
```

## 1. Where to start

| You want to | Use |
| --- | --- |
| Add a verified credit or perk program | [Submit a Perk](.github/ISSUE_TEMPLATE/submit-perk.yml) |
| Fix an amount, rule, trap, or broken URL | [Update a Perk](.github/ISSUE_TEMPLATE/update-perk.yml) |
| Report broken code, matcher, or MCP behavior | [Bug report](.github/ISSUE_TEMPLATE/bug.yml) |
| Report a security issue | [Security Advisory](https://github.com/Colorado-Startups/startup-credits/security/advisories/new) (never a public issue) |

No-company cloud trials and free tiers belong in [SoulCraft-Org/pylon](https://github.com/SoulCraft-Org/pylon), not here.

## 2. Hard rules

| Rule | Why |
| --- | --- |
| First-party `https` pages only; update `source` and `checked` (`YYYY-MM-DD`) | Every fact must trace to the provider's own page |
| Label Colorado Startups arithmetic with `(computed here)` | Never credit computed sums to a provider |
| No `cs_*` or `evidence` JSON keys, no application drafts, no emails | Public catalog only; `tools/checks.ts` rejects private data |
| Zero em dashes (`\u2014`) and zero en dashes (`\u2013`) | `tools/checks.ts` and `catalog/check.ts` reject them |
| Disclose **Perkus** as an AI agent run by Colorado Startups | Required wherever Perkus appears |
| Sign off every commit with `git commit -s` | Required by `.github/dco.yml` |
| Outbound license: CC0 1.0 (and 0BSD for code) | Inbound equals outbound ([`README.md`](README.md#license)) |

## 3. Local checks before pushing

Run every check that touches your change (zero external dependencies):

| Check | Command |
| --- | --- |
| Text, JSON, dash, email, private keys | `node tools/checks.ts --self-test && node tools/checks.ts` |
| Format and verify catalog | `node catalog/check.ts --fix && node catalog/check.ts --self-test && node catalog/check.ts` |
| Matcher self-test and catalog check | `node match/match.ts --self-test && node match/match.ts --check-catalog` |
| Rebuild and verify `dist/perks.json` | `node scripts/export_bundle.ts && node scripts/export_bundle.ts --check` |
| Freshness monitor self-test | `node scripts/freshness.ts --self-test` |
| Perkus stdio MCP self-test | `node mcp/stdio_server.ts --self-test` |
| TypeScript strict check | `npx tsc --noEmit` |

## 4. Valid categories and buckets

| Field | Allowed values |
| --- | --- |
| `bucket` | `incorporated`, `funded_or_partner` |
| `category` | `cloud-gpu`, `ai-inference`, `dev-tools`, `analytics`, `finance-legal`, `design-productivity`, `security`, `other` |
| `covers` | `cpu`, `gpu`, `inference`, `other` |
