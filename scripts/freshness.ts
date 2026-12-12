#!/usr/bin/env node
// SPDX-License-Identifier: 0BSD
/**
 * Check every source and link URL in catalog/programs.json for HTTP status and content hash changes.
 *
 *   node scripts/freshness.ts                      live check against catalog/freshness-hashes.json (fail-open)
 *   node scripts/freshness.ts --update             live check and update state file
 *   node scripts/freshness.ts --dry-run            inspect catalog URLs and baseline with no network calls
 *   node scripts/freshness.ts --state-file PATH    override state file path (default catalog/freshness-hashes.json)
 *   node scripts/freshness.ts --self-test          run local HTTP server tests; writes no repo files
 *
 * Zero external dependencies. Zero secrets. Fail-open on network or HTTP errors.
 * Exit 0: completed (fail-open). Exit 2: bad arguments or unreadable catalog.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(path.resolve(fileURLToPath(import.meta.url))));
export const CATALOG_PATH = path.join(ROOT, 'catalog', 'programs.json');
export const HASHES_FILE = path.join(ROOT, 'catalog', 'freshness-hashes.json');

const USER_AGENT = 'ColoradoStartups-FreshnessCheck/1.0 (+https://github.com/Colorado-Startups/startup-credits)';
const MAX_BODY_BYTES = 2_000_000;

export class FreshnessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FreshnessError';
  }
}

export interface HashEntry {
  programs: string[];
  roles: string[];
  status: number | null;
  sha256: string | null;
  checked: string | null;
}

export interface HashesDoc {
  version: number;
  updated: string | null;
  urls: Record<string, HashEntry>;
}

export type FetcherFn = (
  url: string,
  timeoutMs?: number
) => Promise<{ status: number | null; sha256: string | null; note: string }>;

const ENTITY_MAP: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
  '#x27': "'",
};

function decodeEntitiesSinglePass(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos|nbsp|#39|#x27);/gi, (full, key: string) => {
    return ENTITY_MAP[key.toLowerCase()] ?? full;
  });
}

export function normalizeContent(rawBytes: Buffer | Uint8Array): string {
  const html = Buffer.from(rawBytes).toString('utf8');
  const stripped = html
    .replace(/<(script|style|noscript)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, ' ');
  const normalized = decodeEntitiesSinglePass(stripped).replace(/\s+/g, ' ').trim();
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export function loadJson(filePath: string, required = true): Record<string, unknown> {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' && !required) {
      return { version: 1, updated: null, urls: {} };
    }
    if (code === 'ENOENT') throw new FreshnessError(`missing file: ${filePath}`);
    throw new FreshnessError(`cannot read ${filePath}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function collectUrls(catalog: Record<string, unknown>): Record<string, { programs: string[]; roles: string[] }> {
  const map = new Map<string, { programs: Set<string>; roles: Set<string> }>();
  const rows = Array.isArray(catalog.rows) ? (catalog.rows as Record<string, unknown>[]) : [];
  for (const row of rows) {
    const pid = String(row.id ?? '?');
    for (const role of ['link', 'source'] as const) {
      const url = typeof row[role] === 'string' ? row[role] : '';
      if (!url) continue;
      let entry = map.get(url);
      if (!entry) {
        entry = { programs: new Set(), roles: new Set() };
        map.set(url, entry);
      }
      entry.programs.add(pid);
      entry.roles.add(role);
    }
  }
  const out: Record<string, { programs: string[]; roles: string[] }> = {};
  for (const url of [...map.keys()].sort()) {
    const entry = map.get(url)!;
    out[url] = { programs: [...entry.programs].sort(), roles: [...entry.roles].sort() };
  }
  return out;
}

export async function fetchUrl(
  url: string,
  timeoutMs = 15_000
): Promise<{ status: number | null; sha256: string | null; note: string }> {
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status >= 400) {
      return { status: res.status, sha256: null, note: `HTTP ${res.status}` };
    }
    const reader = res.body?.getReader();
    if (!reader) {
      const buf = Buffer.from(await res.arrayBuffer()).subarray(0, MAX_BODY_BYTES);
      return { status: res.status, sha256: normalizeContent(buf), note: 'ok' };
    }
    const chunks: Buffer[] = [];
    let total = 0;
    while (total < MAX_BODY_BYTES) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        const remaining = MAX_BODY_BYTES - total;
        const slice = value.length > remaining ? value.subarray(0, remaining) : value;
        chunks.push(Buffer.from(slice));
        total += slice.length;
        if (total >= MAX_BODY_BYTES) {
          await reader.cancel();
          break;
        }
      }
    }
    return { status: res.status, sha256: normalizeContent(Buffer.concat(chunks)), note: 'ok' };
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).replace(/\|/g, '/').replace(/\n/g, ' ').trim().slice(0, 80);
    return { status: null, sha256: null, note: `error: ${msg}` };
  }
}

export function buildBaselineDoc(
  urlMap: Record<string, { programs: string[]; roles: string[] }>,
  checkedDate: string
): HashesDoc {
  const urls: Record<string, HashEntry> = {};
  for (const [url, meta] of Object.entries(urlMap)) {
    urls[url] = {
      programs: meta.programs,
      roles: meta.roles,
      status: null,
      sha256: null,
      checked: null,
    };
  }
  return { version: 1, updated: checkedDate, urls };
}

export interface FreshnessResultRow {
  url: string;
  programs: string[];
  roles: string[];
  state: 'pending' | 'baselined' | 'broken' | 'baseline' | 'changed' | 'unchanged';
  status: number | null;
  prev_sha256: string | null;
  curr_sha256: string | null;
  note: string;
}

export interface FreshnessSummary {
  total: number;
  unchanged: number;
  changed: number;
  broken: number;
  baseline: number;
  dry_run: number;
}

export async function checkUrls(
  catalog: Record<string, unknown>,
  hashesDoc: Record<string, unknown>,
  options: { fetcher?: FetcherFn; dryRun?: boolean; checkedDate?: string } = {}
): Promise<{ results: FreshnessResultRow[]; summary: FreshnessSummary; newDoc: HashesDoc }> {
  const checkedDate = options.checkedDate ?? new Date().toISOString().slice(0, 10);
  const fetcher = options.fetcher ?? fetchUrl;
  const dryRun = Boolean(options.dryRun);
  const urlMap = collectUrls(catalog);
  const existing = (hashesDoc.urls && typeof hashesDoc.urls === 'object' ? hashesDoc.urls : {}) as Record<
    string,
    Partial<HashEntry>
  >;

  const results: FreshnessResultRow[] = [];
  const updatedUrls: Record<string, HashEntry> = {};
  const summary: FreshnessSummary = {
    total: Object.keys(urlMap).length,
    unchanged: 0,
    changed: 0,
    broken: 0,
    baseline: 0,
    dry_run: 0,
  };

  for (const [url, meta] of Object.entries(urlMap)) {
    const prev = existing[url] ?? {};
    const prevHash = prev.sha256 ?? null;
    if (dryRun) {
      const state = prevHash === null ? 'pending' : 'baselined';
      summary.dry_run += 1;
      results.push({
        url,
        programs: meta.programs,
        roles: meta.roles,
        state,
        status: prev.status ?? null,
        prev_sha256: prevHash,
        curr_sha256: prevHash,
        note: 'dry-run (no network request)',
      });
      updatedUrls[url] = {
        programs: meta.programs,
        roles: meta.roles,
        status: prev.status ?? null,
        sha256: prevHash,
        checked: prev.checked ?? null,
      };
      continue;
    }

    const { status, sha256: currHash, note } = await fetcher(url);
    let state: FreshnessResultRow['state'];
    if (status === null || status >= 400) {
      state = 'broken';
      summary.broken += 1;
    } else if (prevHash === null) {
      state = 'baseline';
      summary.baseline += 1;
    } else if (currHash !== prevHash) {
      state = 'changed';
      summary.changed += 1;
    } else {
      state = 'unchanged';
      summary.unchanged += 1;
    }

    results.push({
      url,
      programs: meta.programs,
      roles: meta.roles,
      state,
      status,
      prev_sha256: prevHash,
      curr_sha256: currHash,
      note,
    });
    updatedUrls[url] = {
      programs: meta.programs,
      roles: meta.roles,
      status,
      sha256: currHash !== null ? currHash : prevHash,
      checked: status !== null && status < 400 ? checkedDate : (prev.checked ?? null),
    };
  }

  return {
    results,
    summary,
    newDoc: { version: 1, updated: checkedDate, urls: updatedUrls },
  };
}

function shortHash(h: string | null): string {
  return h ? h.slice(0, 12) : 'none';
}

export function renderMarkdown(
  results: readonly FreshnessResultRow[],
  summary: FreshnessSummary,
  checkedDate: string,
  dryRun = false
): string {
  const lines = [
    '## Catalog URL Freshness Report',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Checked date | ${checkedDate} |`,
    `| Mode | ${dryRun ? 'dry-run' : 'live (fail-open)'} |`,
    `| Total unique URLs | ${summary.total} |`,
  ];
  if (dryRun) {
    lines.push(`| Pending baseline | ${results.filter((r) => r.state === 'pending').length} |`);
    lines.push(`| Baselined | ${results.filter((r) => r.state === 'baselined').length} |`);
  } else {
    lines.push(
      `| Unchanged | ${summary.unchanged} |`,
      `| Changed | ${summary.changed} |`,
      `| Broken or unreachable | ${summary.broken} |`,
      `| Newly baselined | ${summary.baseline} |`
    );
  }

  const flagged = results.filter((r) => r.state === 'changed' || r.state === 'broken');
  lines.push('');
  if (flagged.length > 0) {
    lines.push(
      '### Changed or Broken URLs',
      '',
      '| State | Status | Programs | URL | Previous Hash | Current Hash | Note |',
      '| --- | --- | --- | --- | --- | --- | --- |'
    );
    for (const r of flagged) {
      const progs = r.programs.join(', ');
      const status = r.status !== null ? String(r.status) : 'err';
      lines.push(
        `| ${r.state} | ${status} | ${progs} | ${r.url} | ${shortHash(r.prev_sha256)} | ${shortHash(r.curr_sha256)} | ${r.note} |`
      );
    }
  } else if (dryRun) {
    lines.push('Dry-run complete: no network requests sent.');
  } else {
    lines.push('No changed or broken URLs found.');
  }
  return lines.join('\n') + '\n';
}

export function saveJson(filePath: string, doc: unknown): void {
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(doc, null, 1) + '\n', 'utf8');
}

export interface ParsedArgs {
  selfTest: boolean;
  initBaseline: boolean;
  dryRun: boolean;
  update: boolean;
  stateFile: string;
}

export function parseArgs(argv: readonly string[]): ParsedArgs | null {
  const out: ParsedArgs = {
    selfTest: false,
    initBaseline: false,
    dryRun: false,
    update: false,
    stateFile: HASHES_FILE,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--self-test') out.selfTest = true;
    else if (arg === '--init-baseline') out.initBaseline = true;
    else if (arg === '--dry-run') out.dryRun = true;
    else if (arg === '--update') out.update = true;
    else if (arg === '--state-file') {
      const val = argv[i + 1];
      if (!val || val.startsWith('--')) return null;
      out.stateFile = val;
      i += 1;
    } else if (arg.startsWith('--state-file=')) {
      out.stateFile = arg.slice('--state-file='.length);
    } else {
      return null;
    }
  }
  const modes = [out.selfTest, out.initBaseline, out.dryRun, out.update].filter(Boolean).length;
  if (modes > 1) return null;
  if (out.selfTest && out.stateFile !== HASHES_FILE) return null;
  return out;
}

export async function selfTest(): Promise<number> {
  const server = http.createServer((req, res) => {
    if (req.url === '/ok') {
      const body =
        "<html><head><script>window.nonce='xyz';</script></head><body><h1>Acme Startup Program</h1><p>$1,000 credits</p></body></html>";
      res.writeHead(200, { 'content-type': 'text/html', 'content-length': Buffer.byteLength(body) });
      res.end(body);
    } else if (req.url === '/changed') {
      const body = '<html><body><h1>New Terms</h1><p>$2,000 credits</p></body></html>';
      res.writeHead(200, { 'content-type': 'text/html', 'content-length': Buffer.byteLength(body) });
      res.end(body);
    } else if (req.url === '/truncated') {
      res.writeHead(200, { 'content-type': 'text/html', 'content-length': '100' });
      res.write('short');
      res.socket?.destroy();
    } else if (req.url === '/z-after-truncated') {
      const body = '<html><body><h1>Still Scanning</h1></body></html>';
      res.writeHead(200, { 'content-type': 'text/html', 'content-length': Buffer.byteLength(body) });
      res.end(body);
    } else {
      res.writeHead(404, { 'content-length': '0' });
      res.end();
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  const closedSrv = http.createServer();
  await new Promise<void>((resolve) => closedSrv.listen(0, '127.0.0.1', resolve));
  const closedPort = (closedSrv.address() as { port: number }).port;
  await new Promise<void>((resolve) => closedSrv.close(() => resolve()));

  try {
    const base = `http://127.0.0.1:${port}`;
    const okBaselineHash = normalizeContent(
      Buffer.from(
        "<html><script>window.nonce='abc';</script><body><h1>Acme Startup Program</h1>\n  <p>$1,000 credits</p></body></html>"
      )
    );
    const oldChangedHash = normalizeContent(Buffer.from('<html><body><h1>Old Terms</h1><p>$500 credits</p></body></html>'));
    const catalog = {
      rows: [
        { id: 'p-ok', link: `${base}/ok`, source: `${base}/ok` },
        { id: 'p-changed', link: `${base}/changed`, source: `${base}/new` },
        { id: 'p-broken', link: `${base}/missing`, source: `http://127.0.0.1:${closedPort}/down` },
      ],
    };
    const hashes = {
      version: 1,
      updated: '2026-11-12',
      urls: {
        [`${base}/ok`]: { status: 200, sha256: okBaselineHash, checked: '2026-11-12' },
        [`${base}/changed`]: { status: 200, sha256: oldChangedHash, checked: '2026-11-12' },
      },
    };
    const { results, summary } = await checkUrls(catalog, hashes, { checkedDate: '2026-11-27' });
    const byUrl = Object.fromEntries(results.map((r) => [r.url, r]));
    const md = renderMarkdown(results, summary, '2026-11-27');
    const dry = await checkUrls(catalog, hashes, { dryRun: true, checkedDate: '2026-11-27' });

    const scriptWsHash = normalizeContent(
      Buffer.from(
        '<html><head><script>var a=1;</script ><style>p{color:red}</style><noscript>Enable JS</noscript></head><body><h1>Acme</h1></body></html>'
      )
    );
    const plainHash = normalizeContent(Buffer.from('<html><body><h1>Acme</h1></body></html>'));

    const cases: [string, boolean][] = [
      ['script/whitespace changes normalize to same sha256', byUrl[`${base}/ok`]?.state === 'unchanged'],
      ['script end tag with whitespace </script >, style, and noscript skipped', scriptWsHash === plainHash],
      ['content change detected against baseline', byUrl[`${base}/changed`]?.state === 'changed'],
      ['404 on /new marked as broken', byUrl[`${base}/new`]?.state === 'broken'],
      ['404 marked as broken', byUrl[`${base}/missing`]?.state === 'broken' && byUrl[`${base}/missing`]?.status === 404],
      ['unreachable host fails open as broken', byUrl[`http://127.0.0.1:${closedPort}/down`]?.state === 'broken'],
      ['markdown table lists changed and broken URLs', md.includes(`${base}/changed`) && md.includes(`${base}/missing`)],
      ['markdown output has no em or en dashes', !md.includes('\u2014') && !md.includes('\u2013')],
      ['dry-run runs without network calls', dry.summary.dry_run === 5 && dry.results.length === 5],
    ];

    const cat2 = { rows: [{ id: 'p-new', link: `${base}/ok`, source: `${base}/ok` }] };
    const res2 = await checkUrls(cat2, { version: 1, urls: {} }, { checkedDate: '2026-11-27' });
    cases.push(['200 URL without baseline marked as baseline', res2.results[0]?.state === 'baseline']);

    const cat3 = { rows: [{ id: 'p-trunc', link: `${base}/truncated`, source: `${base}/z-after-truncated` }] };
    const res3 = await checkUrls(cat3, { version: 1, urls: {} }, { checkedDate: '2026-11-27' });
    const byUrl3 = Object.fromEntries(res3.results.map((r) => [r.url, r]));
    cases.push([
      'truncated response marks broken and continues scanning remaining URLs',
      byUrl3[`${base}/truncated`]?.state === 'broken' &&
        byUrl3[`${base}/z-after-truncated`]?.state === 'baseline' &&
        res3.summary.broken === 1 &&
        res3.summary.baseline === 1,
    ]);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-ts-'));
    try {
      const customState = path.join(tmp, 'sub', 'hashes.json');
      const ns = parseArgs(['--update', '--state-file', customState]);
      cases.push(['--state-file flag parsed cleanly', Boolean(ns?.update) && ns?.stateFile === customState]);
      const upd = await checkUrls(cat2, loadJson(customState, false), { checkedDate: '2026-11-27' });
      saveJson(customState, upd.newDoc);
      const loaded = loadJson(customState) as { urls: Record<string, { status: number }> };
      cases.push(['custom state file persists updated baseline', loaded.urls[`${base}/ok`]?.status === 200]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }

    let bad = 0;
    for (const [name, ok] of cases) {
      if (!ok) bad += 1;
      console.log(`self-test: ${ok ? 'ok   ' : 'WRONG'} ${name}`);
    }
    console.log(`self-test: ${cases.length - bad} of ${cases.length} cases behave`);
    return bad > 0 ? 1 : 0;
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function main(argv: readonly string[]): Promise<number> {
  const ns = parseArgs(argv.slice(2));
  if (!ns) {
    console.log('Usage: node scripts/freshness.ts [--self-test | --init-baseline | --dry-run | --update] [--state-file PATH]');
    return 2;
  }
  try {
    if (ns.selfTest) return await selfTest();
    if (ns.initBaseline) {
      const catalog = loadJson(CATALOG_PATH);
      const checkedDate = typeof catalog.checked === 'string' ? catalog.checked : new Date().toISOString().slice(0, 10);
      const doc = buildBaselineDoc(collectUrls(catalog), checkedDate);
      saveJson(ns.stateFile, doc);
      const rel = path.isAbsolute(ns.stateFile) ? path.relative(ROOT, ns.stateFile) : ns.stateFile;
      console.log(`freshness: wrote baseline for ${Object.keys(doc.urls).length} URLs to ${rel}`);
      return 0;
    }
    const catalog = loadJson(CATALOG_PATH);
    const hashesDoc = loadJson(ns.stateFile, false);
    const today = new Date().toISOString().slice(0, 10);
    const { results, summary, newDoc } = await checkUrls(catalog, hashesDoc, {
      dryRun: ns.dryRun,
      checkedDate: today,
    });
    if (ns.update && !ns.dryRun) saveJson(ns.stateFile, newDoc);
    process.stdout.write(renderMarkdown(results, summary, today, ns.dryRun));
    return 0;
  } catch (err) {
    if (err instanceof FreshnessError) {
      console.log(`freshness: ${err.message}`);
      return 2;
    }
    throw err;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main(process.argv)
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 2;
    });
}
