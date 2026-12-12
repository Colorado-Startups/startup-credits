#!/usr/bin/env node
// SPDX-License-Identifier: 0BSD
// Maps public dist/perks.json programs into signed Perkules /api/webhook/sync payloads.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface OpenPerkRow {
  readonly id: string;
  readonly program: string;
  readonly provider: string;
  readonly bucket: string;
  readonly category: string;
  readonly credit_first: number | null;
  readonly credit_first_computed: boolean;
  readonly credit_max: number | null;
  readonly credit_max_computed: boolean;
  readonly amount_note: string;
  readonly covers: readonly string[];
  readonly requirements: readonly string[];
  readonly max_age_years?: number | null;
  readonly funding_rule?: string;
  readonly term?: string | null;
  readonly traps: Record<string, unknown>;
  readonly link: string;
  readonly source: string;
  readonly checked: string;
  readonly apply_steps: readonly string[];
}

export interface PerkulesBucketDef {
  readonly id: string;
  readonly label: string;
  readonly requiresMembership?: boolean;
}

export interface PerkulesCategoryDef {
  readonly id: string;
  readonly label: string;
}

export interface PerkulesHubConfigPayload {
  readonly hubName: string;
  readonly topic: string;
  readonly vaultMode: 'dollar' | 'count';
  readonly buckets: readonly PerkulesBucketDef[];
  readonly categories: readonly PerkulesCategoryDef[];
}

export interface PerkulesSyncPayload {
  readonly id: string;
  readonly provider: string;
  readonly program: string;
  readonly bucket: string;
  readonly category: string;
  readonly creditFirstUsd: number | null;
  readonly creditMaxUsd: number | null;
  readonly creditFirstComputed: boolean;
  readonly creditMaxComputed: boolean;
  readonly amountNote: string;
  readonly summary: string;
  readonly covers: readonly string[];
  readonly requirements: readonly string[];
  readonly applySteps: readonly string[];
  readonly fundingRule: string;
  readonly term: string | null;
  readonly tags: readonly string[];
  readonly eligibility: {
    readonly incorporatedRequired: boolean;
    readonly maxAgeYears: number | null;
    readonly needsPartner: boolean;
    readonly fundingRule: string;
  };
  readonly traps: {
    readonly cardRequired: boolean | null;
    readonly overage: string;
    readonly expiry: string;
    readonly trainsOnData: boolean | null;
    readonly notes: readonly string[];
  };
  readonly applyUrl: string;
  readonly sourceUrl: string;
  readonly isExclusive: false;
  readonly checkedAt: string;
  readonly active: true;
  readonly hubConfig?: PerkulesHubConfigPayload;
}

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const PRIVATE_OR_LOCAL_RE =
  /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.home\.arpa|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\..*|0\..*|\[.*\])$/i;

export function assertPublicHttpsUrl(raw: string, field: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`Invalid URL in ${field}: ${raw}`);
  }
  const host = u.hostname.toLowerCase().replace(/\.+$/, '');
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    !host.includes('.') ||
    host === 'cn' ||
    host.endsWith('.cn') ||
    PRIVATE_OR_LOCAL_RE.test(host)
  ) {
    throw new Error(`Disallowed or unsafe URL in ${field}: ${raw}`);
  }
  return u.href;
}

export function assertPublicRecordOnly(node: unknown, where = '$'): void {
  if (Array.isArray(node)) {
    node.forEach((item, idx) => assertPublicRecordOnly(item, `${where}[${idx}]`));
    return;
  }
  if (!node || typeof node !== 'object') return;
  for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
    if (key.startsWith('cs_') || key === 'evidence' || key === 'redemption_code' || key === 'redemptionCode') {
      throw new Error(`Forbidden private field "${key}" at ${where}.${key}`);
    }
    assertPublicRecordOnly(val, `${where}.${key}`);
  }
}

export function signWebhookBody(secret: string, body: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex')}`;
}

export function toPerkulesSyncPayload(row: OpenPerkRow, includeHubConfig = false): PerkulesSyncPayload {
  assertPublicRecordOnly(row);
  if (!SLUG_RE.test(row.id) || !SLUG_RE.test(row.bucket) || !SLUG_RE.test(row.category)) {
    throw new Error(`Invalid slug format in perk "${row.id}"`);
  }
  const applyUrl = assertPublicHttpsUrl(row.link, `${row.id}.link`);
  const sourceUrl = assertPublicHttpsUrl(row.source, `${row.id}.source`);

  const rawTraps = row.traps ?? {};
  const traps = {
    cardRequired: typeof rawTraps.card_required === 'boolean' ? rawTraps.card_required : null,
    overage: typeof rawTraps.overage === 'string' && rawTraps.overage.trim() ? rawTraps.overage : 'unknown',
    expiry:
      typeof rawTraps.expiry === 'string' && rawTraps.expiry.trim()
        ? rawTraps.expiry
        : 'See provider source terms.',
    trainsOnData: typeof rawTraps.trains_on_data === 'boolean' ? rawTraps.trains_on_data : null,
    notes: Array.isArray(rawTraps.other)
      ? rawTraps.other.filter((item): item is string => typeof item === 'string')
      : [],
  };

  return {
    id: row.id,
    provider: row.provider,
    program: row.program,
    bucket: row.bucket,
    category: row.category,
    creditFirstUsd: row.credit_first,
    creditMaxUsd: row.credit_max,
    creditFirstComputed: row.credit_first_computed,
    creditMaxComputed: row.credit_max_computed,
    amountNote: row.amount_note,
    summary: row.amount_note,
    covers: row.covers,
    requirements: row.requirements,
    applySteps: row.apply_steps,
    fundingRule: row.funding_rule ?? 'none',
    term: row.term ?? null,
    tags: [...row.covers],
    eligibility: {
      incorporatedRequired: true,
      maxAgeYears: typeof row.max_age_years === 'number' ? row.max_age_years : null,
      needsPartner: row.bucket === 'funded_or_partner',
      fundingRule: row.funding_rule ?? 'none',
    },
    traps,
    applyUrl,
    sourceUrl,
    isExclusive: false,
    checkedAt: row.checked,
    active: true,
    ...(includeHubConfig
      ? {
          hubConfig: {
            hubName: 'Colorado Startups',
            topic: 'verified startup credit and perk programs for Colorado founders',
            vaultMode: 'dollar' as const,
            buckets: [
              { id: 'incorporated', label: 'Incorporated', requiresMembership: false },
              { id: 'funded_or_partner', label: 'Funded or Partner', requiresMembership: false },
            ],
            categories: [
              { id: 'cloud-gpu', label: 'Cloud & GPU' },
              { id: 'ai-inference', label: 'AI Inference' },
              { id: 'dev-tools', label: 'Dev Tools' },
              { id: 'finance-legal', label: 'Finance & Legal' },
              { id: 'design-productivity', label: 'Design & Productivity' },
            ],
          },
        }
      : {}),
  };
}

export function buildSyncPayloads(rows: readonly OpenPerkRow[]): PerkulesSyncPayload[] {
  return rows.map((row, idx) => toPerkulesSyncPayload(row, idx === 0));
}

function runSelfTest(): void {
  const sample: OpenPerkRow = {
    id: 'databricks-for-startups',
    program: 'Databricks for Startups',
    provider: 'Databricks',
    bucket: 'incorporated',
    category: 'dev-tools',
    credit_first: 0,
    credit_first_computed: false,
    credit_max: 100000,
    credit_max_computed: false,
    amount_note: 'Up to $100,000 in free platform credits.',
    covers: ['other'],
    requirements: ['Incorporated company'],
    max_age_years: 7,
    funding_rule: 'none',
    term: '24 months',
    traps: {
      card_required: false,
      overage: 'bills',
      trains_on_data: false,
      other: ['First-party verification note'],
    },
    link: 'https://www.databricks.com/company/startups',
    source: 'https://www.databricks.com/company/startups',
    checked: '2026-12-12',
    apply_steps: ['Submit startup form'],
  };
  const payloads = buildSyncPayloads([sample]);
  assert.equal(payloads.length, 1);
  const first = payloads[0]!;
  assert.equal(first.isExclusive, false);
  assert.equal(first.eligibility.incorporatedRequired, true);
  assert.equal(first.eligibility.needsPartner, false);
  assert.equal(first.traps.cardRequired, false);
  assert.equal(first.traps.trainsOnData, false);
  assert.deepEqual(first.traps.notes, ['First-party verification note']);
  assert.equal(first.hubConfig?.hubName, 'Colorado Startups');
  assert.equal(first.hubConfig?.buckets[0]?.id, 'incorporated');
  assert.equal(first.hubConfig?.categories[0]?.id, 'cloud-gpu');
  assert.match(signWebhookBody('secret-demo', JSON.stringify(first)), /^sha256=[0-9a-f]{64}$/);
  for (const badKey of ['cs_private', 'evidence', 'redemption_code', 'redemptionCode']) {
    assert.throws(() => toPerkulesSyncPayload({ ...sample, [badKey]: 'bad' } as unknown as OpenPerkRow));
  }
  assert.throws(() =>
    toPerkulesSyncPayload({ ...sample, traps: { nested: { evidence: 'secret' } } } as unknown as OpenPerkRow),
  );
  assert.throws(() => assertPublicHttpsUrl('http://127.0.0.1/hook', 'syncUrl'));
  console.log('sync_perkules.ts --self-test passed (12 assertions).');
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  if (args.has('--self-test')) {
    runSelfTest();
    return;
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const rows = JSON.parse(fs.readFileSync(path.join(root, 'dist', 'perks.json'), 'utf8')) as OpenPerkRow[];
  const payloads = buildSyncPayloads(rows);

  const syncUrlRaw = (process.env.PERKULES_SYNC_URL ?? '').trim();
  const webhookSecret = (process.env.SYNC_WEBHOOK_SECRET ?? '').trim();
  const dryRun = args.has('--dry-run') || !syncUrlRaw || !webhookSecret;

  if (dryRun) {
    console.log(
      `Dry-run validated ${payloads.length} signed Perkules sync payloads (first=${payloads[0]?.id ?? 'none'}).`,
    );
    return;
  }

  const syncUrl = assertPublicHttpsUrl(syncUrlRaw, 'PERKULES_SYNC_URL');
  for (const payload of payloads) {
    const body = JSON.stringify(payload);
    const sig = signWebhookBody(webhookSecret, body);
    const res = await fetch(syncUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': sig,
      },
      body,
    });
    if (!res.ok) {
      throw new Error(`Sync failed for ${payload.id}: HTTP ${res.status}`);
    }
  }
  console.log(`Synced ${payloads.length} perks to Perkules webhook.`);
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  void main();
}
