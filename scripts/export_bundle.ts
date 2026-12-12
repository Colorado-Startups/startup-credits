#!/usr/bin/env node
// SPDX-License-Identifier: 0BSD
/**
 * Build and validate the open-data dist/perks.json bundle from catalog/programs.json.
 *
 *   node scripts/export_bundle.ts              write dist/perks.json and print category counts and stats
 *   node scripts/export_bundle.ts --check      verify dist/perks.json matches catalog/programs.json and schema
 *   node scripts/export_bundle.ts --stats      print JSON summary stats for catalog/programs.json
 *   node scripts/export_bundle.ts --self-test  run seeded tests; writes nothing to the repository
 *
 * Zero external dependencies. Output is a clean open-data JSON array (no cs_* or evidence fields).
 * Exit 0: clean. Exit 1: validation or drift finding. Exit 2: bad arguments or missing input file.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(path.resolve(fileURLToPath(import.meta.url))));
export const CATALOG_PATH = path.join(ROOT, 'catalog', 'programs.json');
export const OUT_FILE = path.join(ROOT, 'dist', 'perks.json');

export const BUCKETS = ['incorporated', 'funded_or_partner'] as const;
export const CATEGORIES = [
  'cloud-gpu',
  'ai-inference',
  'dev-tools',
  'analytics',
  'finance-legal',
  'design-productivity',
  'security',
  'other',
] as const;
export const COVERS = ['cpu', 'gpu', 'inference', 'other'] as const;
export const OPEN_FIELDS = [
  'id',
  'program',
  'provider',
  'bucket',
  'category',
  'credit_first',
  'credit_first_computed',
  'credit_max',
  'credit_max_computed',
  'amount_note',
  'covers',
  'requirements',
  'max_age_years',
  'funding_rule',
  'term',
  'traps',
  'link',
  'source',
  'checked',
  'apply_steps',
] as const;
export const TRAP_FIELDS = ['card_required', 'expiry', 'overage', 'trains_on_data', 'other'] as const;

const DASHES = ['\u2014', '\u2013'] as const;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/;
const EXAMPLE_DOMAINS_RE = /(^|\.)(example\.(com|org|net)|[a-z0-9-]+\.invalid)$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HTTPS_RE = /^https:\/\/[^/\s]+\S*$/;

export class BundleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BundleError';
  }
}

export interface BundleStats {
  total: number;
  checked: string | null;
  buckets: Record<string, number>;
  categories: Record<string, number>;
  covers: Record<string, number>;
  with_credit_max: number;
  total_stated_max_usd: number;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function loadJson<T = Record<string, unknown>>(filePath: string): T {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch (err) {
    throw new BundleError(`cannot read ${filePath}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function hasPrivateKey(node: unknown): boolean {
  if (isPlainObject(node)) {
    for (const [k, v] of Object.entries(node)) {
      if (k.startsWith('cs_') || k === 'evidence' || hasPrivateKey(v)) return true;
    }
  } else if (Array.isArray(node)) {
    return node.some((x) => hasPrivateKey(x));
  }
  return false;
}

function* iterStrings(node: unknown): Generator<string> {
  if (typeof node === 'string') {
    yield node;
  } else if (isPlainObject(node)) {
    for (const v of Object.values(node)) yield* iterStrings(v);
  } else if (Array.isArray(node)) {
    for (const x of node) yield* iterStrings(x);
  }
}

export function validatePerk(row: unknown, index: number): string[] {
  const idLabel = isPlainObject(row) ? String(row.id ?? '?') : '?';
  const where = `perk[${index}] (${idLabel})`;
  if (!isPlainObject(row)) return [`${where}: not an object`];

  const out: string[] = [];
  const rowKeys = Object.keys(row);
  const extra = rowKeys.filter((k) => !(OPEN_FIELDS as readonly string[]).includes(k)).sort();
  const missing = OPEN_FIELDS.filter((k) => !(k in row) || row[k] === undefined).sort();
  if (extra.length) out.push(`${where}: unexpected fields ${JSON.stringify(extra)}`);
  if (missing.length) out.push(`${where}: missing fields ${JSON.stringify(missing)}`);

  if (hasPrivateKey(row)) out.push(`${where}: contains a private key (cs_* or evidence)`);
  if (!BUCKETS.includes(row.bucket as (typeof BUCKETS)[number])) {
    out.push(`${where}: invalid bucket ${JSON.stringify(row.bucket)}`);
  }
  if (!CATEGORIES.includes(row.category as (typeof CATEGORIES)[number])) {
    out.push(`${where}: invalid category ${JSON.stringify(row.category)}`);
  }
  const covers = row.covers;
  if (
    !Array.isArray(covers) ||
    covers.length === 0 ||
    !covers.every((c) => typeof c === 'string' && COVERS.includes(c as (typeof COVERS)[number]))
  ) {
    out.push(`${where}: invalid covers`);
  }
  const traps = row.traps;
  if (!isPlainObject(traps) || JSON.stringify(Object.keys(traps).sort()) !== JSON.stringify([...TRAP_FIELDS].sort())) {
    out.push(`${where}: invalid traps object`);
  }
  for (const urlKey of ['link', 'source'] as const) {
    if (!HTTPS_RE.test(String(row[urlKey] ?? ''))) out.push(`${where}: ${urlKey} is not an https URL`);
  }
  if (!DATE_RE.test(String(row.checked ?? ''))) out.push(`${where}: invalid checked date`);

  for (const s of iterStrings(row)) {
    if (DASHES.some((d) => s.includes(d))) {
      out.push(`${where}: contains an em or en dash`);
      break;
    }
  }
  for (const s of iterStrings(row)) {
    const m = EMAIL_RE.exec(s);
    if (m && !EXAMPLE_DOMAINS_RE.test((m[1] ?? '').toLowerCase())) {
      out.push(`${where}: contains an email address`);
      break;
    }
  }
  return out;
}

export function buildBundle(catalog: Record<string, unknown>): Record<string, unknown>[] {
  const rank = new Map<string, number>(BUCKETS.map((b, i) => [b, i]));
  const rawRows = Array.isArray(catalog.rows) ? ([...catalog.rows] as Record<string, unknown>[]) : [];
  rawRows.sort((a, b) => {
    const ra = rank.get(String(a.bucket)) ?? BUCKETS.length;
    const rb = rank.get(String(b.bucket)) ?? BUCKETS.length;
    if (ra !== rb) return ra - rb;
    const pa = String(a.provider ?? '').toLowerCase();
    const pb = String(b.provider ?? '').toLowerCase();
    if (pa !== pb) return pa < pb ? -1 : 1;
    const pga = String(a.program ?? '').toLowerCase();
    const pgb = String(b.program ?? '').toLowerCase();
    if (pga !== pgb) return pga < pgb ? -1 : 1;
    return 0;
  });
  return rawRows.map((r) => {
    const item: Record<string, unknown> = {};
    for (const k of OPEN_FIELDS) item[k] = r[k] === undefined ? null : r[k];
    return item;
  });
}

export function renderBundle(perks: readonly Record<string, unknown>[]): string {
  return JSON.stringify(perks, null, 1) + '\n';
}

export function computeStats(catalog: Record<string, unknown>, perks: readonly Record<string, unknown>[]): BundleStats {
  const buckets: Record<string, number> = Object.fromEntries(BUCKETS.map((b) => [b, 0]));
  const categories: Record<string, number> = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  const covers: Record<string, number> = Object.fromEntries(COVERS.map((c) => [c, 0]));
  let withCreditMax = 0;
  let totalStatedMaxUsd = 0;

  for (const p of perks) {
    const b = String(p.bucket ?? '');
    if (b in buckets) buckets[b] = (buckets[b] ?? 0) + 1;
    const cat = String(p.category ?? '');
    if (cat in categories) categories[cat] = (categories[cat] ?? 0) + 1;
    for (const cov of Array.isArray(p.covers) ? (p.covers as unknown[]) : []) {
      const cs = String(cov);
      if (cs in covers) covers[cs] = (covers[cs] ?? 0) + 1;
    }
    if (typeof p.credit_max === 'number' && Number.isFinite(p.credit_max)) {
      withCreditMax += 1;
      if (!p.credit_max_computed) totalStatedMaxUsd += Math.trunc(p.credit_max);
    }
  }

  return {
    total: perks.length,
    checked: typeof catalog.checked === 'string' ? catalog.checked : null,
    buckets,
    categories,
    covers,
    with_credit_max: withCreditMax,
    total_stated_max_usd: totalStatedMaxUsd,
  };
}

export function formatStats(stats: BundleStats): string {
  const catList = Object.entries(stats.categories)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
  const covList = Object.entries(stats.covers)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
  return [
    `bundle: ${stats.total} perks (checked ${stats.checked})`,
    `buckets: incorporated=${stats.buckets.incorporated}, funded_or_partner=${stats.buckets.funded_or_partner}`,
    `categories: ${catList}`,
    `covers: ${covList}`,
    `credit_max: ${stats.with_credit_max} programs state a dollar cap (catalog stated sum: $${stats.total_stated_max_usd.toLocaleString('en-US')}, computed here)`,
  ].join('\n');
}

export function checkBundle(catalogPath = CATALOG_PATH, outPath = OUT_FILE): { findings: string[]; stats: BundleStats } {
  const catalog = loadJson(catalogPath);
  const perks = buildBundle(catalog);
  const findings: string[] = [];
  if (perks.length === 0) findings.push('bundle is empty');
  const seenIds = new Set<unknown>();
  perks.forEach((perk, i) => {
    findings.push(...validatePerk(perk, i));
    if (seenIds.has(perk.id)) findings.push(`duplicate id: ${String(perk.id)}`);
    seenIds.add(perk.id);
  });
  const expectedText = renderBundle(perks);
  try {
    const actualText = fs.readFileSync(outPath, 'utf8');
    if (actualText !== expectedText) {
      findings.push(`${outPath} is out of date; run node scripts/export_bundle.ts`);
    }
  } catch {
    findings.push(`${outPath} is missing; run node scripts/export_bundle.ts`);
  }
  return { findings, stats: computeStats(catalog, perks) };
}

export function writeBundle(
  catalogPath = CATALOG_PATH,
  outPath = OUT_FILE
): { findings: string[]; stats: BundleStats | null } {
  const catalog = loadJson(catalogPath);
  const perks = buildBundle(catalog);
  const findings: string[] = [];
  perks.forEach((perk, i) => {
    findings.push(...validatePerk(perk, i));
  });
  if (findings.length > 0) return { findings, stats: null };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, renderBundle(perks), 'utf8');
  return { findings: [], stats: computeStats(catalog, perks) };
}

export function selfTest(): number {
  const sampleRow: Record<string, unknown> = {
    id: 'acme-gpu',
    program: 'Acme GPU Credits',
    provider: 'Acme',
    bucket: 'incorporated',
    category: 'cloud-gpu',
    credit_first: 500,
    credit_first_computed: false,
    credit_max: 5000,
    credit_max_computed: false,
    amount_note: '$500 to $5,000 in GPU credits.',
    covers: ['gpu'],
    requirements: ['Registered company'],
    max_age_years: 5,
    funding_rule: 'none',
    term: '12 months',
    traps: {
      card_required: true,
      expiry: '12 months',
      overage: 'bills',
      trains_on_data: null,
      other: [],
    },
    link: 'https://acme.example/apply',
    source: 'https://acme.example/startups',
    checked: '2026-11-12',
    apply_steps: ['Open link.', 'Submit form.'],
  };

  const cases: [string, boolean][] = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'export-bundle-ts-'));
  try {
    const catPath = path.join(tmp, 'programs.json');
    const outPath = path.join(tmp, 'dist', 'perks.json');
    fs.writeFileSync(catPath, JSON.stringify({ version: 1, checked: '2026-11-12', rows: [sampleRow] }), 'utf8');

    const missing = checkBundle(catPath, outPath);
    cases.push(['missing dist/perks.json fails --check', missing.findings.length > 0]);

    const wrote = writeBundle(catPath, outPath);
    cases.push(['write_bundle writes clean bundle', wrote.findings.length === 0 && wrote.stats?.total === 1]);
    cases.push(['stats count category correctly', wrote.stats?.categories['cloud-gpu'] === 1]);

    const okCheck = checkBundle(catPath, outPath);
    cases.push(['matching dist/perks.json passes --check', okCheck.findings.length === 0]);

    fs.writeFileSync(outPath, '[]\n', 'utf8');
    const drift = checkBundle(catPath, outPath);
    cases.push(['stale dist/perks.json fails --check', drift.findings.length > 0]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  cases.push(['cs_* field rejected by validate_perk', validatePerk({ ...sampleRow, cs_note: 'private' }, 0).length > 0]);
  cases.push(['unknown category rejected by validate_perk', validatePerk({ ...sampleRow, category: 'invalid-cat' }, 0).length > 0]);

  let bad = 0;
  for (const [name, ok] of cases) {
    if (!ok) bad += 1;
    console.log(`self-test: ${ok ? 'ok   ' : 'WRONG'} ${name}`);
  }
  console.log(`self-test: ${cases.length - bad} of ${cases.length} cases behave`);
  return bad > 0 ? 1 : 0;
}

function main(argv: readonly string[]): number {
  const args = argv.slice(2);
  try {
    if (args.length === 1 && args[0] === '--self-test') return selfTest();
    if (args.length === 1 && args[0] === '--check') {
      const { findings, stats } = checkBundle();
      for (const line of findings) console.log(`export: ${line}`);
      console.log(formatStats(stats));
      return findings.length > 0 ? 1 : 0;
    }
    if (args.length === 1 && args[0] === '--stats') {
      const catalog = loadJson(CATALOG_PATH);
      const perks = buildBundle(catalog);
      console.log(JSON.stringify(computeStats(catalog, perks), null, 2));
      return 0;
    }
    if (args.length === 0) {
      const { findings, stats } = writeBundle();
      for (const line of findings) console.log(`export: ${line}`);
      if (findings.length > 0 || !stats) return 1;
      console.log(formatStats(stats));
      console.log(`wrote ${path.relative(ROOT, OUT_FILE)}`);
      return 0;
    }
    console.log('Usage: node scripts/export_bundle.ts [--check | --stats | --self-test]');
    return 2;
  } catch (err) {
    if (err instanceof BundleError) {
      console.log(`export: ${err.message}`);
      return 2;
    }
    throw err;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv);
}
