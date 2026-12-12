# Startup credits & Perkus MCP

Find verified startup credits, check traps, and match your company in seconds.

Brand: [Colorado Startups brand guide](https://colorado-startups.github.io/brand/) | Tracking: [Project Board #16](https://github.com/orgs/Colorado-Startups/projects/16)

This repository holds 47 verified startup credit and discount programs for cloud compute, GPUs, AI inference, dev tools, design, and finance. Every row comes from the provider's own page on its `checked` date.

Credits anyone can claim with no registered company (cloud free tiers and trials) live in [SoulCraft-Org/pylon](https://github.com/SoulCraft-Org/pylon).

## Architecture

```mermaid
flowchart LR
  Catalog["catalog/programs.json (47 perks)"] --> Match["match/match.ts"]
  Catalog --> Bundle["scripts/export_bundle.ts -> dist/perks.json"]
  Catalog --> Fresh["scripts/freshness.ts (67 URLs)"]
  Catalog --> Perkus["Perkus MCP (AI agent)"]
  Profile["Founder profile JSON"] --> Match
  Match --> Perkus
  Perkus --> Apps["13+ AI Desktop Apps + Claude Plugin"]
  Bundle --> Perkules["Colorado-Startups/perkules Sync (product.lock)"]
```

| Component | Purpose | Key files and commands |
| --- | --- | --- |
| `catalog/` | 47 verified perks across 2 buckets and 8 categories | `catalog/programs.json`, `node catalog/check.ts` |
| `match/` | Zero-dependency matcher (`yes`, `check`, `no`) | `node match/match.ts match/examples/colorado-preseed-ai.json` |
| `mcp/`, `plugins/perkus/` | **Perkus** (AI agent run by Colorado Startups, **Powered by [Perkules](https://github.com/Colorado-Startups/perkules)**): read-only MCP and Claude plugin | `server.json`, `node mcp/stdio_server.ts` |
| `scripts/`, `dist/` | Open-data `dist/perks.json` bundle, URL freshness monitor, and signed Perkules sync | `node scripts/export_bundle.ts --check`, `node scripts/sync_perkules.ts --self-test` |
| `guides/`, `program/` | GPU credits guide and Accelerator Program design | `guides/free-gpu-credits-for-founders.md`, `program/DESIGN.md` |
| `tools/`, `quality/` | Text, JSON, dash, email, private-field, and secret gates | `node tools/checks.ts` |

## Bucket & Category scoreboard

### Buckets

| Bucket | Eligibility gate | Programs |
| --- | --- | --- |
| `incorporated` | Needs a registered company | 28 |
| `funded_or_partner` | Needs outside funding, a partner code, or an invitation | 19 |
| **Total** | **Verified catalog (`checked` 2026-12-12)** | **47** |

### Categories

| Category | Covers | Programs |
| --- | --- | --- |
| `cloud-gpu` | Cloud VMs, bare-metal GPUs, and accelerated clusters | 28 |
| `dev-tools` | Hosting, repos, databases, IDEs, and CI sandboxes | 8 |
| `ai-inference` | Model APIs, voice AI, and generative media inference | 7 |
| `design-productivity` | 3D CAD/CAM and team workspace tools | 2 |
| `finance-legal` | Incorporation and business banking perks | 2 |
| `analytics` | Product analytics and telemetry perks | 0 |
| `security` | Compliance and security platform perks | 0 |
| `other` | Other verified startup credit programs | 0 |

## Connect Perkus MCP (13+ Desktop Apps · Powered by Perkules)

**Disclosure:** Perkus is an AI agent run by Colorado Startups, Powered by [Perkules](https://github.com/Colorado-Startups/perkules). It provides read-only access to `catalog/programs.json` and `match/match.ts` with no API key (`https://coloradostartups.org/mcp/perkus`).

### Tools exposed by Perkus

| Tool | What it does |
| --- | --- |
| `match_perks` | Evaluates a founder profile (`yes`, `check`, `no`) with quoted rules and apply steps |
| `search_perks` | Filters perks by keyword, `category`, `bucket`, `covers`, `funding_rule`, or dollar cap |
| `compare_credits` | Compares dollar caps, terms, and traps across 2 or more programs |
| `check_traps` | Checks `card_required`, `expiry`, `overage`, `trains_on_data`, and fine print |
| `perk_details` | Returns the full catalog row, `apply_steps`, `link`, `source`, and `checked` date |

### 1. Claude Desktop & Claude Code

Install the standalone Perkus plugin from this repository's marketplace, or add the HTTP MCP directly:

```text
/plugin marketplace add Colorado-Startups/startup-credits
/plugin install perkus@perkus
```

```bash
claude mcp add --transport http perkus https://coloradostartups.org/mcp/perkus
```

### 2. OpenCode (`mcp.servers` + `oauth: false`)

Add Perkus to `opencode.json`:

```json
{
  "mcp": {
    "servers": {
      "perkus": {
        "type": "remote",
        "url": "https://coloradostartups.org/mcp/perkus",
        "oauth": false
      }
    }
  }
}
```

### 3. Devin (`devin mcp add -s user`)

```bash
devin mcp add -s user perkus https://coloradostartups.org/mcp/perkus
```

### 4. Zed (`context_servers`)

Add Perkus to Zed's `settings.json`:

```json
{
  "context_servers": {
    "perkus": {
      "url": "https://coloradostartups.org/mcp/perkus"
    }
  }
}
```

### 5. Goose (Streamable HTTP)

Add a Streamable HTTP extension in `~/.config/goose/config.yaml`:

```yaml
extensions:
  perkus:
    type: streamable_http
    uri: https://coloradostartups.org/mcp/perkus
    enabled: true
```

### 6. GitHub Copilot (VS Code `servers` + Global `mcpServers`)

Workspace `.vscode/mcp.json` (`servers`):

```json
{
  "servers": {
    "perkus": {
      "type": "http",
      "url": "https://coloradostartups.org/mcp/perkus"
    }
  }
}
```

Global user `mcp.json` (`mcpServers`):

```json
{
  "mcpServers": {
    "perkus": {
      "type": "http",
      "url": "https://coloradostartups.org/mcp/perkus"
    }
  }
}
```

### 7. Gemini (`httpUrl`)

Add Perkus to `~/.gemini/settings.json`:

```json
{
  "mcpServers": {
    "perkus": {
      "httpUrl": "https://coloradostartups.org/mcp/perkus"
    }
  }
}
```

### 8. More Supported AI Desktops (ChatGPT / Codex, Antigravity, Grok Build, M365 Copilot, LM Studio, AnythingLLM)

Any streamable HTTP MCP desktop (`ChatGPT / Codex`, `Microsoft 365 Copilot`, `Antigravity`, `Grok Build`, `LM Studio`, `AnythingLLM`) connects to `https://coloradostartups.org/mcp/perkus` with no key, or runs `node mcp/stdio_server.ts` locally. Bard, Meta AI, and `.cn` endpoints stay excluded.

### Local offline stdio runner

Run Perkus locally with Node.js 24 and zero dependencies:

```bash
node mcp/stdio_server.ts
```

## Quick CLI match

| Step | Action |
| --- | --- |
| 1. Copy a profile | Copy [`match/examples/colorado-preseed-ai.json`](match/examples/colorado-preseed-ai.json); leave unknown fields `null` |
| 2. Run the matcher | `node match/match.ts my-startup.json` |
| 3. Read the guide | No Node.js? Open [the GPU founder guide](guides/free-gpu-credits-for-founders.md) or [`dist/perks.json`](dist/perks.json) |

## Contribute

See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [Project Board #16](https://github.com/orgs/Colorado-Startups/projects/16).

| Step | Command or link |
| --- | --- |
| 1. Pick or open an issue | Use the [Submit Perk](.github/ISSUE_TEMPLATE/submit-perk.yml) or [Update Perk](.github/ISSUE_TEMPLATE/update-perk.yml) form |
| 2. Branch and edit | Edit `catalog/programs.json` from a first-party `https` source and update `source` + `checked` |
| 3. Format and bundle | `node catalog/check.ts --fix && node scripts/export_bundle.ts` |
| 4. Run all checks | `node tools/checks.ts && node catalog/check.ts && node match/match.ts --check-catalog && npx tsc --noEmit` |
| 5. Sign off and PR | `git commit -s` and open a pull request |

Colorado Startups publishes this catalog for founders; it is not a partner of any provider listed, and no provider paid to appear.

## License

Everything Colorado Startups wrote here is dedicated to the public domain under [CC0 1.0](LICENSE). The code (`tools/`, `match/match.ts`, `catalog/check.ts`, `scripts/`, `mcp/`, `.github/workflows/`) is also offered under [0BSD](LICENSES/0BSD.txt). Your contribution comes in under the same terms. Provider names and marks belong to their owners.
