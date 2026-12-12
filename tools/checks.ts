#!/usr/bin/env node
// SPDX-License-Identifier: 0BSD
/**
 * The repository's text checks, defined once. CI calls this file; anyone may run it before a commit.
 *
 *   node tools/checks.ts              check the tracked and new files of this repository
 *   node tools/checks.ts --self-test  seeded trees that must pass and must fail
 *
 * Checks:
 *   json     every *.json parses
 *   dash     no em dash and no en dash in any text file (house rule: a spaced en dash reads as an em dash)
 *   email    no email address in a text file, except reserved example domains (contact data never enters git)
 *   private  no file at a path this repository never holds, and no JSON key that starts with cs_ or is evidence
 * Exit 0: clean. Exit 1: a finding. Exit 2: could not check (infrastructure, not a finding).
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DASHES = ['\u2014', '\u2013'] as const;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g;
const EXAMPLE_DOMAINS_RE = /(^|\.)(example\.(com|org|net)|[a-z0-9-]+\.invalid)$/;
const PRIVATE_NAMES = new Set([
  'accounts.registry.json',
  'llc-restart.json',
  'keys.toml',
  'signins.toml',
  'recommendations.md',
  'no-promote.json',
]);
const PRIVATE_DIRS = new Set(['local', 'credit-applications', 'applications', 'partners']);
const SKIP_DIRS = new Set(['.git', 'node_modules']);

export class CannotCheck extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CannotCheck';
  }
}

function walkTree(dir: string, root: string, out: string[]): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTree(full, root, out);
    } else if (entry.isFile()) {
      out.push(path.relative(root, full).split(path.sep).join('/'));
    }
  }
}

export function files(root: string): string[] {
  if (fs.existsSync(path.join(root, '.git'))) {
    try {
      const stdout = execFileSync(
        'git',
        ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
        { encoding: 'buffer' }
      );
      return stdout
        .toString('utf8')
        .split('\0')
        .filter((p) => p.length > 0 && !p.startsWith('node_modules/'));
    } catch {
      throw new CannotCheck('git ls-files failed');
    }
  }
  const found: string[] = [];
  walkTree(root, root, found);
  return found;
}

export function privateKeys(node: unknown, where: string): string[] {
  const out: string[] = [];
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (k.startsWith('cs_') || k === 'evidence') {
        out.push(`${where}.${k}`);
      }
      out.push(...privateKeys(v, `${where}.${k}`));
    }
  } else if (Array.isArray(node)) {
    node.forEach((v, i) => {
      out.push(...privateKeys(v, `${where}[${i}]`));
    });
  }
  return out;
}

export function check(root: string): string[] {
  const out: string[] = [];
  for (const rel of files(root)) {
    const parts = rel.split('/');
    const fileName = parts[parts.length - 1] ?? '';
    const dirParts = parts.slice(0, -1);
    if (PRIVATE_NAMES.has(fileName) || dirParts.some((d) => PRIVATE_DIRS.has(d))) {
      out.push(`private: ${rel} is a path that stays in the private repository`);
    }
    const fullPath = path.join(root, rel);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(fullPath);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    const raw = fs.readFileSync(fullPath);
    if (raw.subarray(0, 8000).includes(0)) continue;

    const text = raw.toString('utf8');
    if (rel.endsWith('.json')) {
      try {
        const doc: unknown = JSON.parse(text);
        for (const k of privateKeys(doc, '$')) {
          out.push(`private: ${rel} has the key ${k}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        out.push(`json: ${rel} does not parse (${msg})`);
      }
    }

    const lines = text.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const lineNo = idx + 1;
      if (DASHES.some((d) => line.includes(d))) {
        out.push(`dash: ${rel}:${lineNo} has an em or en dash; use a comma, semicolon, period or parentheses`);
      }
      EMAIL_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = EMAIL_RE.exec(line)) !== null) {
        const domain = (m[1] ?? '').toLowerCase();
        if (!EXAMPLE_DOMAINS_RE.test(domain)) {
          out.push(`email: ${rel}:${lineNo} has an email address; contact data stays out of git`);
        }
      }
    });
  }
  return out;
}

export function selfTest(): number {
  const cases: readonly [string, Record<string, string>, string | null][] = [
    ['a clean tree passes', { 'README.md': 'Plain text.\n', 'a.json': '{"x": 1}\n' }, null],
    ['an em dash is found', { 'README.md': 'one \u2014 two\n' }, 'dash'],
    ['an en dash is found', { 'README.md': 'one \u2013 two\n' }, 'dash'],
    ['an email address is found', { 'README.md': 'write to someone' + '@' + 'company.co\n' }, 'email'],
    ['an example.com address is allowed', { 'README.md': 'a@example.com and b@test.invalid\n' }, null],
    ['JSON that does not parse is found', { 'a.json': '{nope\n' }, 'json'],
    ['a cs_ key is found', { 'a.json': '{"rows": [{"id": "x", "cs_status": "open"}]}\n' }, 'private'],
    ['an evidence key is found, nested', { 'a.json': '{"rows": [{"t": {"evidence": []}}]}\n' }, 'private'],
    ['a key that only contains cs_ passes', { 'a.json': '{"docs_url": "x"}\n' }, null],
    ['a private file name is found', { 'catalog/keys.toml': 'x\n' }, 'private'],
    ['a private folder is found', { 'applications/aws.md': 'draft\n' }, 'private'],
    ['a local/ folder is found', { 'local/notes.md': 'x\n' }, 'private'],
    ['a binary file is skipped', { 'logo.png': '\0\u2014' }, null],
  ];

  let bad = 0;
  for (const [name, tree, want] of cases) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'checks-ts-'));
    try {
      for (const [rel, content] of Object.entries(tree)) {
        const dest = path.join(tmp, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, content, 'utf8');
      }
      const found = check(tmp);
      const ok = want === null ? found.length === 0 : found.length > 0 && found.every((f) => f.startsWith(`${want}:`));
      if (!ok) bad += 1;
      console.log(`self-test: ${ok ? 'ok   ' : 'WRONG'} ${name}${ok ? '' : ` (found ${JSON.stringify(found)})`}`);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  console.log(`self-test: ${cases.length - bad} of ${cases.length} cases behave`);
  return bad > 0 ? 1 : 0;
}

function main(argv: readonly string[]): number {
  try {
    const args = argv.slice(2);
    if (args.length === 1 && args[0] === '--self-test') {
      return selfTest();
    }
    if (args.length > 0) {
      console.log('Usage: node tools/checks.ts [--self-test]');
      return 2;
    }
    const root = path.dirname(path.dirname(path.resolve(fileURLToPath(import.meta.url))));
    const out = check(root);
    for (const line of out) {
      console.log(`checks: ${line}`);
    }
    console.log(out.length === 0 ? 'checks: clean' : `checks: ${out.length} finding(s)`);
    return out.length > 0 ? 1 : 0;
  } catch (err) {
    if (err instanceof CannotCheck) {
      console.log(`checks: could not check: ${err.message} (infrastructure, not a finding)`);
      return 2;
    }
    throw err;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv);
}
