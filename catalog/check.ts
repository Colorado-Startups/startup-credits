#!/usr/bin/env node
// SPDX-License-Identifier: 0BSD
/**
 * Check catalog/programs.json: schema, canonical layout, plain text, no private fields.
 *
 *   node catalog/check.ts              check every row and report findings
 *   node catalog/check.ts --fix        rewrite catalog/programs.json in canonical layout, then check
 *   node catalog/check.ts --self-test  seeded good and bad documents that must pass or fail
 *
 * Exit 0: clean. Exit 1: findings. Exit 2: infrastructure or bad arguments (not a finding).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(path.resolve(fileURLToPath(import.meta.url))));
export const CATALOG_PATH = path.join(ROOT, 'catalog', 'programs.json');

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
export const OVERAGE = ['bills', 'stops', 'unknown', null] as const;
export const TOP_KEYS = ['version', 'about', 'checked', 'buckets', 'rows'] as const;
export const ROW_FIELDS = [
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
export const TEXT_FIELDS = ['program', 'provider', 'amount_note'] as const;

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STEPS_MIN = 2;
const STEPS_MAX = 5;
const STEP_WORDS = 25;
const DASHES = ['\u2014', '\u2013'] as const;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const COMPUTED_RE = /\bsum\b|buys about|that is \$|twelve months/i;
const SENTENCE_SPLIT_RE = /(?<=[.;])\s+/;
const COMPUTED_LABEL = '(computed here)';

export class CannotCheck extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CannotCheck';
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isMoney(v: unknown): boolean {
  return v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0);
}

function isTextList(v: unknown, allowEmpty = true): boolean {
  if (!Array.isArray(v)) return false;
  if (!allowEmpty && v.length === 0) return false;
  return v.every((x) => typeof x === 'string' && x.trim().length > 0);
}

function* iterStrings(node: unknown): Generator<string> {
  if (typeof node === 'string') {
    yield node;
  } else if (Array.isArray(node)) {
    for (const item of node) yield* iterStrings(item);
  } else if (isPlainObject(node)) {
    for (const val of Object.values(node)) yield* iterStrings(val);
  }
}

function* iterKeys(node: unknown): Generator<string> {
  if (Array.isArray(node)) {
    for (const item of node) yield* iterKeys(item);
  } else if (isPlainObject(node)) {
    for (const [k, v] of Object.entries(node)) {
      yield k;
      yield* iterKeys(v);
    }
  }
}

export function checkRow(row: unknown, where: string): string[] {
  if (!isPlainObject(row)) return [`${where}: is not an object`];
  const out: string[] = [];
  const rowKeys = Object.keys(row);
  const missing = ROW_FIELDS.filter((k) => !(k in row));
  const extra = rowKeys.filter((k) => !(ROW_FIELDS as readonly string[]).includes(k));
  if (missing.length) out.push(`${where}: missing ${JSON.stringify(missing)}`);
  if (extra.length) out.push(`${where}: unexpected keys ${JSON.stringify(extra)}`);

  const id = row.id;
  if (typeof id !== 'string' || !SLUG_RE.test(id)) {
    out.push(`${where}: id ${JSON.stringify(id)} is not lowercase ASCII letters, digits and '-'`);
  }
  for (const k of TEXT_FIELDS) {
    const v = row[k];
    if (typeof v !== 'string' || !v.trim()) out.push(`${where}: ${k} is not text`);
  }
  if (!BUCKETS.includes(row.bucket as (typeof BUCKETS)[number])) {
    out.push(`${where}: bucket ${JSON.stringify(row.bucket)} is not one of ${JSON.stringify(BUCKETS)}`);
  }
  if (!CATEGORIES.includes(row.category as (typeof CATEGORIES)[number])) {
    out.push(`${where}: category ${JSON.stringify(row.category)} is not one of ${JSON.stringify(CATEGORIES)}`);
  }
  for (const k of ['credit_first', 'credit_max'] as const) {
    if (!isMoney(row[k])) out.push(`${where}: ${k} is not a USD number or null`);
  }
  for (const k of ['credit_first_computed', 'credit_max_computed'] as const) {
    if (typeof row[k] !== 'boolean') out.push(`${where}: ${k} is not true or false`);
  }
  const first = row.credit_first;
  const top = row.credit_max;
  if (typeof first === 'number' && typeof top === 'number' && first > top) {
    out.push(`${where}: credit_first is above credit_max`);
  }
  const covers = row.covers;
  if (
    !Array.isArray(covers) ||
    covers.length === 0 ||
    !covers.every((c) => typeof c === 'string' && COVERS.includes(c as (typeof COVERS)[number]))
  ) {
    out.push(`${where}: covers is not a non-empty list from ${JSON.stringify([...COVERS].sort())}`);
  }
  if (!isTextList(row.requirements, false)) {
    out.push(`${where}: requirements is not a non-empty list of text`);
  }
  const age = row.max_age_years;
  if (age !== null && age !== undefined) {
    if (typeof age !== 'number' || !Number.isInteger(age) || age <= 0) {
      out.push(`${where}: max_age_years is not a positive whole number or null`);
    }
  }
  if (typeof row.funding_rule !== 'string') {
    out.push(`${where}: funding_rule is not text (match/match.ts --check-catalog holds the vocabulary)`);
  }
  if (row.term !== null && row.term !== undefined && typeof row.term !== 'string') {
    out.push(`${where}: term is not text or null`);
  }

  const traps = row.traps;
  if (!isPlainObject(traps)) {
    out.push(`${where}: traps is not an object`);
  } else {
    const tKeys = Object.keys(traps).sort();
    const wantKeys = [...TRAP_FIELDS].sort();
    if (JSON.stringify(tKeys) !== JSON.stringify(wantKeys)) {
      out.push(`${where}: traps fields are not exactly ${JSON.stringify(TRAP_FIELDS)}`);
    }
    for (const k of ['card_required', 'trains_on_data'] as const) {
      if (traps[k] !== true && traps[k] !== false && traps[k] !== null) {
        out.push(`${where}: traps.${k} is not true, false or null`);
      }
    }
    if (!OVERAGE.includes(traps.overage as (typeof OVERAGE)[number])) {
      out.push(`${where}: traps.overage is not bills, stops, unknown or null`);
    }
    if (!isTextList(traps.other)) {
      out.push(`${where}: traps.other is not a list of text`);
    }
  }

  for (const k of ['link', 'source'] as const) {
    const val = typeof row[k] === 'string' ? row[k] : '';
    if (!val.startsWith('https://')) out.push(`${where}: ${k} is not an https URL`);
  }
  if (!DATE_RE.test(typeof row.checked === 'string' ? row.checked : '')) {
    out.push(`${where}: checked is not YYYY-MM-DD`);
  }

  const steps = row.apply_steps;
  if (!isTextList(steps) || (steps as string[]).length < STEPS_MIN || (steps as string[]).length > STEPS_MAX) {
    out.push(`${where}: apply_steps is not ${STEPS_MIN} to ${STEPS_MAX} steps of text`);
  } else {
    (steps as string[]).forEach((s, idx) => {
      const words = s.trim().split(/\s+/).filter(Boolean);
      if (words.length > STEP_WORDS) out.push(`${where}: apply step ${idx + 1} is over ${STEP_WORDS} words`);
    });
  }

  for (const s of iterStrings(row)) {
    if (DASHES.some((d) => s.includes(d))) {
      out.push(`${where}: an em or en dash (use a comma, colon or parentheses)`);
      break;
    }
  }
  for (const s of iterStrings(row)) {
    if (EMAIL_RE.test(s)) {
      out.push(`${where}: an email address in a public field`);
      break;
    }
  }
  for (const s of iterStrings(row)) {
    for (const sent of s.split(SENTENCE_SPLIT_RE)) {
      if (COMPUTED_RE.test(sent) && !sent.includes(COMPUTED_LABEL)) {
        out.push(`${where}: arithmetic without ${COMPUTED_LABEL}: ${JSON.stringify(sent.slice(0, 80))}`);
      }
    }
  }

  return out;
}

export function canonical(doc: Record<string, unknown>): Record<string, unknown> {
  const rank = new Map<string, number>(BUCKETS.map((b, i) => [b, i]));
  const rawRows = Array.isArray(doc.rows) ? ([...doc.rows] as Record<string, unknown>[]) : [];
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

  const out: Record<string, unknown> = {};
  for (const k of TOP_KEYS) out[k] = doc[k];
  out.rows = rawRows.map((r) => {
    const ordered: Record<string, unknown> = {};
    for (const k of ROW_FIELDS) {
      if (k in r) ordered[k] = r[k];
    }
    for (const [k, v] of Object.entries(r)) {
      if (!(k in ordered)) ordered[k] = v;
    }
    return ordered;
  });
  return out;
}

export function render(doc: Record<string, unknown>): string {
  return JSON.stringify(doc, null, 1) + '\n';
}

export function checkDoc(doc: unknown, text: string | null = null): string[] {
  if (!isPlainObject(doc)) return ['programs.json is not a JSON object'];
  const out: string[] = [];
  const topDiff = [
    ...Object.keys(doc).filter((k) => !(TOP_KEYS as readonly string[]).includes(k)),
    ...TOP_KEYS.filter((k) => !(k in doc)),
  ].sort();
  if (topDiff.length) out.push(`top-level keys are not exactly ${JSON.stringify(TOP_KEYS)}: ${JSON.stringify(topDiff)}`);
  if (doc.version !== 1) out.push('version is not 1');
  if (typeof doc.about !== 'string') out.push('about is not text');
  if (!DATE_RE.test(typeof doc.checked === 'string' ? doc.checked : '')) out.push('top-level checked is not YYYY-MM-DD');
  if (JSON.stringify(doc.buckets) !== JSON.stringify([...BUCKETS])) {
    out.push(`buckets is not ${JSON.stringify(BUCKETS)}`);
  }
  const rows = doc.rows;
  if (!Array.isArray(rows) || rows.length === 0) return [...out, 'rows is empty or not a list'];
  for (const k of iterKeys(doc)) {
    if (k.startsWith('cs_') || k === 'evidence') out.push(`a private key ${JSON.stringify(k)} is in the document`);
  }
  const seen = new Set<unknown>();
  rows.forEach((row, i) => {
    const rid = isPlainObject(row) ? row.id : undefined;
    const where = `row ${i} (${typeof rid === 'string' && rid ? rid : '?'})`;
    out.push(...checkRow(row, where));
    if (seen.has(rid)) out.push(`${where}: duplicate id`);
    seen.add(rid);
    if (isPlainObject(row) && String(row.checked ?? '') > String(doc.checked ?? '')) {
      out.push(`${where}: checked is after the top-level checked date`);
    }
  });
  if (text !== null && out.length === 0 && render(canonical(doc)) !== text) {
    out.push('programs.json is not in canonical order and format: run node catalog/check.ts --fix');
  }
  return out;
}

export function loadCatalog(filePath: string): { doc: Record<string, unknown> | null; text: string } {
  let text: string;
  try {
    const raw = fs.readFileSync(filePath);
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') throw new CannotCheck(`${filePath} is missing`);
    throw new CannotCheck(`${filePath} cannot be read (${err instanceof Error ? err.message : String(err)})`);
  }
  try {
    return { doc: JSON.parse(text) as Record<string, unknown>, text };
  } catch (err) {
    return { doc: null, text: `programs.json does not parse as JSON (${err instanceof Error ? err.message : String(err)})` };
  }
}

export function runCatalogCheck(filePath: string, fix = false): string[] {
  const { doc, text } = loadCatalog(filePath);
  if (doc === null) return [text];
  const out = checkDoc(doc, fix ? null : text);
  if (fix && out.length === 0) {
    fs.writeFileSync(filePath, render(canonical(doc)), 'utf8');
  }
  return out;
}

export function selfTest(): number {
  const good: Record<string, unknown> = {
    id: 'p1',
    program: 'Credits',
    provider: 'Acme',
    bucket: 'incorporated',
    category: 'cloud-gpu',
    credit_first: 1000,
    credit_first_computed: false,
    credit_max: 5000,
    credit_max_computed: false,
    amount_note: 'n',
    covers: ['gpu'],
    requirements: ['a company'],
    max_age_years: 10,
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
    apply_steps: ['Open the apply page.', 'Submit the form.'],
  };

  const env = (rows: unknown[], top: Record<string, unknown> = {}): Record<string, unknown> => ({
    version: 1,
    about: 'a',
    checked: '2026-11-12',
    buckets: [...BUCKETS],
    rows,
    ...top,
  });

  const v = (kw: Record<string, unknown>): Record<string, unknown> => ({
    ...structuredClone(good),
    ...kw,
  });

  const without = (k: string): Record<string, unknown> => {
    const copy = structuredClone(good);
    delete copy[k];
    return copy;
  };

  const trap = (kw: Record<string, unknown>): Record<string, unknown> =>
    v({ traps: { ...(good.traps as Record<string, unknown>), ...kw } });

  const cases: readonly [string, Record<string, unknown>, boolean][] = [
    ['a clean row passes', env([good]), false],
    ['a cs_status field is refused', env([v({ cs_status: 'have' })]), true],
    ['an evidence field is refused', env([v({ evidence: [{ url: 'https://acme.example', quote: 'q' }] })]), true],
    ['a private key inside traps is refused', env([trap({ cs_note: 'x' })]), true],
    ['a private top-level key is refused', env([good], { cs_summary: 'x' }), true],
    ['a missing field is refused', env([without('apply_steps')]), true],
    ['a bad bucket fails', env([v({ bucket: 'seed' })]), true],
    ['a bad category fails', env([v({ category: 'hardware' })]), true],
    ['a missing category fails', env([without('category')]), true],
    ['a no_incorporation row fails: those live in SoulCraft-Org/pylon', env([v({ bucket: 'no_incorporation' })]), true],
    ['a string amount fails', env([v({ credit_max: '$5,000' })]), true],
    ['a first amount above the max fails', env([v({ credit_first: 9000 })]), true],
    ['a missing computed flag fails', env([without('credit_max_computed')]), true],
    ['unlabeled arithmetic fails', env([v({ amount_note: '$30 a month; $360 is twelve months of it.' })]), true],
    ['an unlabeled sum fails', env([v({ amount_note: 'The total is the sum of the two caps.' })]), true],
    [
      'labeled arithmetic passes',
      env([v({ amount_note: '$30 buys about 9 hours (computed here).', credit_max_computed: true })]),
      false,
    ],
    ['an em dash fails', env([v({ amount_note: 'one \u2014 two' })]), true],
    ['an en dash in a step fails', env([v({ apply_steps: ['Open it \u2013 now.', 'Submit.'] })]), true],
    ['an email in a public field fails', env([v({ requirements: ['write to x' + '@' + 'acme.example'] })]), true],
    ['an http source fails', env([v({ source: 'http://acme.example' })]), true],
    ['an http link fails', env([v({ link: 'http://acme.example/apply' })]), true],
    ['one apply step is too few', env([v({ apply_steps: ['Apply.'] })]), true],
    ['six apply steps are too many', env([v({ apply_steps: ['Do it.', 'Do it.', 'Do it.', 'Do it.', 'Do it.', 'Do it.'] })]), true],
    ['an apply step over 25 words fails', env([v({ apply_steps: ['word '.repeat(26), 'Submit.'] })]), true],
    ['an unknown cover fails', env([v({ covers: ['storage'] })]), true],
    ['an unknown overage fails', env([trap({ overage: 'maybe' })]), true],
    ['a bad date fails', env([v({ checked: '12 Nov 2026' })]), true],
    ['a row checked after the file date fails', env([v({ checked: '2026-12-01' })]), true],
    ['a duplicate id fails', env([good, good]), true],
    ['an empty catalog fails', env([]), true],
    ['an uppercase id fails', env([v({ id: 'P1' })]), true],
  ];

  let bad = 0;
  for (const [name, doc, want] of cases) {
    const ok = (checkDoc(doc).length > 0) === want;
    if (!ok) bad += 1;
    console.log(`self-test: ${ok ? 'ok   ' : 'WRONG'} ${name}`);
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-check-ts-'));
  try {
    const p = path.join(tmp, 'programs.json');
    const doc = env([
      v({ id: 'p2', provider: 'Ace', bucket: 'funded_or_partner' }),
      v({ id: 'p0', provider: 'Ace' }),
      good,
    ]);
    fs.writeFileSync(p, JSON.stringify(doc), 'utf8');
    const unsorted = runCatalogCheck(p).length > 0;
    const fixed = runCatalogCheck(p, true).length === 0 && runCatalogCheck(p).length === 0;
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as { rows: { id: string }[] };
    const ids = parsed.rows.map((r) => r.id);
    const sortOk = unsorted && fixed && JSON.stringify(ids) === JSON.stringify(['p0', 'p1', 'p2']);
    if (!sortOk) bad += 1;
    console.log(`self-test: ${sortOk ? 'ok   ' : 'WRONG'} a file out of order fails, and --fix sorts it by bucket`);

    fs.writeFileSync(p, 'not json', 'utf8');
    const parseOk = runCatalogCheck(p).length > 0;
    if (!parseOk) bad += 1;
    console.log(`self-test: ${parseOk ? 'ok   ' : 'WRONG'} bytes that are not JSON are a finding`);

    let missingOk = false;
    try {
      runCatalogCheck(path.join(tmp, 'missing.json'));
    } catch (err) {
      missingOk = err instanceof CannotCheck;
    }
    if (!missingOk) bad += 1;
    console.log(`self-test: ${missingOk ? 'ok   ' : 'WRONG'} a missing file is infrastructure (exit 2), not a finding`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  console.log(bad === 0 ? 'self-test passed' : 'self-test FAILED');
  return bad > 0 ? 1 : 0;
}

function main(argv: readonly string[]): number {
  const args = argv.slice(2);
  if (args.length === 1 && args[0] === '--self-test') return selfTest();
  if (args.length > 1 || (args.length === 1 && args[0] !== '--fix')) {
    console.log('Usage: node catalog/check.ts [--fix | --self-test]');
    return 2;
  }
  const fix = args[0] === '--fix';
  try {
    const out = runCatalogCheck(CATALOG_PATH, fix);
    for (const line of out) console.log(`catalog: ${line}`);
    if (out.length > 0) {
      console.log(`catalog: ${out.length} finding(s)`);
      return 1;
    }
    const { doc } = loadCatalog(CATALOG_PATH);
    const n = Array.isArray(doc?.rows) ? doc.rows.length : 0;
    console.log(`catalog: clean, ${n} programs${fix ? ', rewritten in canonical form' : ''}`);
    return 0;
  } catch (err) {
    if (err instanceof CannotCheck) {
      console.log(`catalog: could not check (${err.message}); infrastructure, not a finding`);
      return 2;
    }
    throw err;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv);
}
