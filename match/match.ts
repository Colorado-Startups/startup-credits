#!/usr/bin/env node
// SPDX-License-Identifier: 0BSD
/**
 * Match a startup's profile to the catalog programs it can get into, citing each program's requirements.
 *
 *   node match/match.ts PROFILE.json            the short list: what to apply for, with the steps
 *   node match/match.ts PROFILE.json --json     the same as JSON
 *   node match/match.ts --check-catalog         every catalog row has what this script reads (CI)
 *   node match/match.ts --self-test             seeded profiles and programs that must match, need a check, or fail
 *
 * Zero external dependencies. The catalog is catalog/programs.json.
 * Exit 0: done (or a clean catalog). Exit 1: --check-catalog found an unreadable row. Exit 2: bad profile or args.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(path.resolve(fileURLToPath(import.meta.url))));
export const CATALOG_PATH = path.join(ROOT, 'catalog', 'programs.json');

export const STAGES = ['idea', 'pre-seed', 'seed', 'series-a', 'series-b', 'series-c', 'growth'] as const;
export const PARTNERS = [
  'none',
  'vc',
  'accelerator',
  'incubator',
  'angel_network',
  'university',
  'community',
] as const;
export const BUCKETS = ['incorporated', 'funded_or_partner'] as const;
export const NEEDS = ['cpu', 'gpu', 'inference', 'other'] as const;
export const READS = [
  'id',
  'program',
  'provider',
  'bucket',
  'credit_max',
  'covers',
  'requirements',
  'max_age_years',
  'funding_rule',
  'link',
  'apply_steps',
  'source',
  'checked',
] as const;
export const FUNDING_RULES = [
  'none',
  'no equity funding allowed',
  'pre-Series B',
  'raised over $1M',
  'recent Series A to E round',
  'VC from a partner network',
  'partner or accelerator code',
  'invite or selection',
] as const;

export const NO_COMPANY =
  'No company yet? Credits that need no company are in https://github.com/SoulCraft-Org/pylon';

const INDUSTRY_RULES: readonly [RegExp, string][] = [
  [/generative media/i, 'generative-media'],
  [/\bweb3\b|blockchain/i, 'web3'],
  [
    /\bAI[- ](builder|startup|first|enabled|is core|workloads|applications|development)|voice AI|\bAI is core/i,
    'ai',
  ],
];
const PLACE_RE = /\bcountr(y|ies)\b|\bbased in\b|\bregistered in\b|\blocated in\b|\bheadquartered\b|\boperations\b.*\bUS\b/i;
const JUDGED_RE =
  /\b(evaluates?|weighs|decides?|discretion|approv(e|es|ed|al|ing)|select(s|ed|ive|ion)?|review(s|ed|ing)?|case by case|accepted into|sets the amount|invit(e|es|ed|ing|ation))\b/i;
const ACCEPTED_INTO_RE = /\baccepted into (.+?)(?:\s*\(|[,;.]|$)/i;
const NAMED_PARTNER_RE = /\b(?:an? )?((?:approved|select) .+? partner)\b/i;
const JUDGED_NOT_RE = /\bnever approved\b|\bpreviously accepted\b/i;
const FOR_PROFIT_ONLY_RE = /for-profit|not a nonprofit/i;
const NONPROFIT_OK_RE = /nonprofits? (are )?welcome/i;

export class Usage extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Usage';
  }
}

export interface ValidatedProfile {
  stage: string | null;
  funding_usd: number | null;
  incorporated: boolean | null;
  for_profit: boolean | null;
  founded_year: number | null;
  industry: string[];
  location: { country?: string; region?: string };
  needs: string[];
  partner: { type: string; name: string | null };
}

export interface MatchResult {
  id: string;
  program: string;
  provider: string;
  credit_max: number | null;
  verdict: 'yes' | 'check' | 'no';
  reasons: string[];
  requirements: string[];
  apply_link: string;
  apply_steps: string[];
  source: string;
  checked: string;
  category?: string;
  bucket?: string;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function loadJson<T = Record<string, unknown>>(filePath: string, what: string): T {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch (err) {
    throw new Usage(`cannot read the ${what} at ${filePath}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function validateProfile(raw: unknown, year: number): ValidatedProfile {
  if (!isPlainObject(raw)) throw new Usage('the profile must be a JSON object');
  const bad: string[] = [];

  const stage = raw.stage ?? null;
  if (stage !== null && (typeof stage !== 'string' || !STAGES.includes(stage as (typeof STAGES)[number]))) {
    bad.push(`stage must be one of ${STAGES.join(', ')} (or null)`);
  }

  const funding = raw.funding_usd ?? null;
  if (funding !== null && (typeof funding !== 'number' || !Number.isFinite(funding) || funding < 0)) {
    bad.push('funding_usd must be a number of US dollars, 0 or more (or null)');
  }

  for (const key of ['incorporated', 'for_profit'] as const) {
    const val = raw[key];
    if (val !== undefined && val !== null && typeof val !== 'boolean') {
      bad.push(`${key} must be true, false or null`);
    }
  }

  const founded = raw.founded_year ?? null;
  if (founded !== null && (typeof founded !== 'number' || !Number.isInteger(founded) || founded < 1900 || founded > year)) {
    bad.push(`founded_year must be a year from 1900 to ${year} (or null)`);
  }

  const rawInd = raw.industry ?? [];
  if (!Array.isArray(rawInd) || !rawInd.every((t) => typeof t === 'string')) {
    bad.push('industry must be a list of tags such as ["ai"]');
  }

  const rawLoc = raw.location ?? {};
  if (!isPlainObject(rawLoc)) {
    bad.push('location must be an object such as {"country": "US", "region": "Colorado"}');
  }

  const rawNeeds = raw.needs ?? [];
  if (
    !Array.isArray(rawNeeds) ||
    !rawNeeds.every((n) => typeof n === 'string' && NEEDS.includes(n as (typeof NEEDS)[number]))
  ) {
    bad.push(`needs must be a list drawn from ${NEEDS.join(', ')} (or empty for any)`);
  }

  const rawPartner = raw.partner ?? { type: 'none' };
  const partnerType = isPlainObject(rawPartner) ? (rawPartner.type ?? 'none') : null;
  if (
    !isPlainObject(rawPartner) ||
    typeof partnerType !== 'string' ||
    !PARTNERS.includes(partnerType as (typeof PARTNERS)[number])
  ) {
    bad.push(`partner.type must be one of ${PARTNERS.join(', ')}`);
  }

  if (bad.length > 0) throw new Usage(`bad profile: ${bad.join('; ')}`);

  return {
    stage: stage as string | null,
    funding_usd: funding as number | null,
    incorporated: (raw.incorporated ?? null) as boolean | null,
    for_profit: (raw.for_profit ?? null) as boolean | null,
    founded_year: founded as number | null,
    industry: (rawInd as string[]).map((t) => t.toLowerCase()),
    location: rawLoc as { country?: string; region?: string },
    needs: [...(rawNeeds as string[])],
    partner: {
      type: String((rawPartner as Record<string, unknown>).type ?? 'none'),
      name: typeof (rawPartner as Record<string, unknown>).name === 'string'
        ? ((rawPartner as Record<string, unknown>).name as string)
        : null,
    },
  };
}

export function decider(line: string, provider: string): string {
  const mAcc = ACCEPTED_INTO_RE.exec(line);
  if (mAcc) return `needs acceptance into ${mAcc[1]!.trim()}, which decides ("${line}")`;
  const mPart = NAMED_PARTNER_RE.exec(line);
  if (mPart) {
    const partnerPhrase = mPart[1]!;
    const article = 'aeiou'.includes(partnerPhrase[0]?.toLowerCase() ?? '') ? 'an' : 'a';
    return `needs ${article} ${partnerPhrase}; confirm the profile has one ("${line}")`;
  }
  return `${provider} decides ("${line}")`;
}

export function judge(
  program: Record<string, unknown>,
  p: ValidatedProfile,
  year: number
): { verdict: 'yes' | 'check' | 'no'; reasons: string[] } {
  const fails: string[] = [];
  const checks: string[] = [];
  const notes: string[] = [];

  const bucket = String(program.bucket ?? '');
  const rule = String(program.funding_rule ?? '');
  const provider = String(program.provider ?? '');
  const covers = Array.isArray(program.covers) ? (program.covers as string[]) : [];

  if (p.needs.length > 0 && !p.needs.some((n) => covers.includes(n))) {
    fails.push(`covers ${covers.join(', ') || 'nothing stated'}; the profile needs ${p.needs.join(', ')}`);
  }

  const inc = p.incorporated;
  if (bucket === 'incorporated') {
    if (inc === false) fails.push('needs a registered company; the profile says not incorporated');
    else if (inc === null) checks.push('needs a registered company; the profile leaves incorporated blank');
  } else if (bucket === 'funded_or_partner' && inc !== true) {
    checks.push(
      'the catalog does not say whether this program needs a registered company; the profile is not incorporated or leaves it blank'
    );
  }

  const stage = p.stage;
  const raised = p.funding_usd;
  const ptype = p.partner.type;

  if (
    bucket === 'funded_or_partner' &&
    rule !== 'VC from a partner network' &&
    rule !== 'partner or accelerator code' &&
    rule !== 'invite or selection'
  ) {
    if (raised === 0 && ptype === 'none') {
      fails.push(
        'needs outside equity funding, an investor or a partner code; the profile has raised $0 and has no partner'
      );
    } else if (raised === null && ptype === 'none') {
      checks.push('needs outside equity funding, an investor or a partner code; the profile leaves funding_usd blank');
    } else {
      checks.push("needs outside funding or a partner of the kind the requirements name; confirm the profile's counts");
    }
  }

  if (rule === 'none') {
    // open to incorporated startups
  } else if (rule === 'no equity funding allowed') {
    if (raised === null) checks.push('allows no equity funding; the profile leaves funding_usd blank');
    else if (raised > 0) fails.push(`allows no equity funding; the profile has raised $${Math.round(raised).toLocaleString('en-US')}`);
  } else if (rule === 'pre-Series B') {
    if (stage === null) checks.push('before Series B only; the profile leaves stage blank');
    else if (STAGES.indexOf(stage as (typeof STAGES)[number]) >= STAGES.indexOf('series-b')) {
      fails.push(`before Series B only; the profile is at ${stage}`);
    }
  } else if (rule === 'raised over $1M') {
    if (raised === null) checks.push('needs over $1M raised; the profile leaves funding_usd blank');
    else if (raised <= 1_000_000) fails.push(`needs over $1M raised; the profile has raised $${Math.round(raised).toLocaleString('en-US')}`);
  } else if (rule === 'recent Series A to E round') {
    if (stage === null) checks.push('needs a recent Series A to E round; the profile leaves stage blank');
    else if (STAGES.indexOf(stage as (typeof STAGES)[number]) < STAGES.indexOf('series-a')) {
      fails.push(`needs a recent Series A to E round; the profile is at ${stage}`);
    } else {
      checks.push('needs a recent Series A to E round; confirm the round is recent enough');
    }
  } else if (rule === 'VC from a partner network') {
    if (ptype === 'none') {
      fails.push(`needs a partner in ${provider}'s network (the catalog names a VC); the profile has none`);
    } else {
      checks.push(
        `needs a partner in ${provider}'s network (the catalog names a VC); confirm the profile's ${ptype.replace(/_/g, ' ')} is in it`
      );
    }
  } else if (rule === 'partner or accelerator code') {
    if (ptype === 'none') {
      fails.push(`needs a code from a partner in ${provider}'s network; the profile has no partner`);
    } else {
      checks.push(
        `needs a code from a partner in ${provider}'s network; confirm the profile's ${ptype.replace(/_/g, ' ')} is one and will issue a code`
      );
    }
  } else if (rule === 'invite or selection') {
    checks.push(`by invitation or selection; ${provider} decides`);
  } else {
    checks.push(`funding rule this script does not know: ${JSON.stringify(rule)}; read the requirements`);
  }

  const limit = typeof program.max_age_years === 'number' ? program.max_age_years : null;
  const founded = p.founded_year;
  if (limit !== null) {
    if (founded === null) {
      checks.push(`must be founded within ${limit} years; the profile leaves founded_year blank`);
    } else {
      const age = year - founded;
      if (age > limit) fails.push(`must be founded within ${limit} years; the profile was founded ${age} years ago`);
      else if (age === limit) checks.push(`must be founded within ${limit} years; the profile is at the limit, confirm the date`);
    }
  }

  const reqs = Array.isArray(program.requirements) ? (program.requirements as string[]) : [];
  for (const line of reqs) {
    if (JUDGED_RE.test(line) && !JUDGED_NOT_RE.test(line)) checks.push(decider(line, provider));
    if (FOR_PROFIT_ONLY_RE.test(line) && !NONPROFIT_OK_RE.test(line)) {
      if (p.for_profit === false) fails.push(`for-profit only ("${line}"); the profile is a nonprofit`);
      else if (p.for_profit === null) checks.push(`for-profit only ("${line}"); the profile leaves for_profit blank`);
    }
    if (PLACE_RE.test(line)) {
      const where = [p.location.region, p.location.country].filter(Boolean).join(', ');
      checks.push(`a place rule ("${line}"); confirm it fits ${where || 'the company'}`);
    }
    for (const [pattern, tag] of INDUSTRY_RULES) {
      if (pattern.test(line)) {
        if (p.industry.includes(tag)) notes.push(`industry rule ("${line}") matches the profile's ${tag} tag`);
        else checks.push(`an industry rule ("${line}"); the profile has no ${tag} tag`);
        break;
      }
    }
  }

  if (fails.length > 0) return { verdict: 'no', reasons: fails };
  if (checks.length > 0) return { verdict: 'check', reasons: [...checks, ...notes] };
  return { verdict: 'yes', reasons: notes.length > 0 ? notes : ['every rule the profile can decide passes'] };
}

export function matchCatalog(catalog: Record<string, unknown>, profile: unknown, year: number): MatchResult[] {
  const p = validateProfile(profile, year);
  const rows = Array.isArray(catalog.rows) ? (catalog.rows as Record<string, unknown>[]) : [];
  const rank = { yes: 0, check: 1, no: 2 } as const;
  const out: MatchResult[] = rows.map((prog) => {
    const { verdict, reasons } = judge(prog, p, year);
    return {
      id: String(prog.id),
      program: String(prog.program),
      provider: String(prog.provider),
      credit_max: typeof prog.credit_max === 'number' ? prog.credit_max : null,
      verdict,
      reasons,
      requirements: Array.isArray(prog.requirements) ? (prog.requirements as string[]) : [],
      apply_link: String(prog.link ?? ''),
      apply_steps: Array.isArray(prog.apply_steps) ? (prog.apply_steps as string[]) : [],
      source: String(prog.source ?? ''),
      checked: String(prog.checked ?? ''),
    };
  });
  out.sort((a, b) => {
    if (rank[a.verdict] !== rank[b.verdict]) return rank[a.verdict] - rank[b.verdict];
    const ca = a.credit_max ?? 0;
    const cb = b.credit_max ?? 0;
    if (ca !== cb) return cb - ca;
    const pa = a.provider.toLowerCase();
    const pb = b.provider.toLowerCase();
    return pa < pb ? -1 : pa > pb ? 1 : 0;
  });
  return out;
}

export function report(results: readonly MatchResult[], catalogChecked: unknown, incorporated: unknown = null): string {
  const lines: string[] = incorporated === true ? [] : [NO_COMPANY];
  lines.push(
    `Programs from the catalog checked ${String(catalogChecked)}. Amounts are the published ceilings, as each source page states them. Meeting the rules is not acceptance: each provider decides.`,
    ''
  );
  const titles = { yes: 'Apply: you meet every stated rule', check: 'Confirm first, then apply' } as const;
  for (const verdict of ['yes', 'check'] as const) {
    const group = results.filter((r) => r.verdict === verdict);
    lines.push(`## ${titles[verdict]} (${group.length})`);
    for (const r of group) {
      const amount = r.credit_max ? `up to $${r.credit_max.toLocaleString('en-US')}` : 'amount not stated';
      lines.push(`- ${r.provider}: ${r.program} (${amount})`);
      if (verdict === 'check') {
        for (const why of r.reasons) lines.push(`    confirm: ${why}`);
      }
      r.apply_steps.forEach((step, idx) => {
        lines.push(`    ${idx + 1}. ${step}`);
      });
      lines.push(`    apply: ${r.apply_link}`);
      lines.push(`    source: ${r.source} (read ${r.checked})`);
    }
    lines.push('');
  }
  const noGroup = results.filter((r) => r.verdict === 'no');
  lines.push(`## Not a match (${noGroup.length})`);
  for (const r of noGroup) lines.push(`- ${r.provider}: ${r.program}: ${r.reasons[0] ?? ''}`);
  return lines.join('\n') + '\n';
}

export function checkCatalog(catalog: Record<string, unknown>): string[] {
  const out: string[] = [];
  const rows = Array.isArray(catalog.rows) ? (catalog.rows as Record<string, unknown>[]) : [];
  for (const r of rows) {
    const name = String(r.id ?? '?');
    const missing = READS.filter((k) => !(k in r));
    if (missing.length > 0) out.push(`${name}: missing ${JSON.stringify(missing)}`);
    if (!BUCKETS.includes(r.bucket as (typeof BUCKETS)[number])) {
      out.push(`${name}: bucket ${JSON.stringify(r.bucket)} is not one this script knows`);
    }
    if (!FUNDING_RULES.includes(r.funding_rule as (typeof FUNDING_RULES)[number])) {
      out.push(`${name}: funding_rule ${JSON.stringify(r.funding_rule)} is not in FUNDING_RULES; add its test`);
    }
    if (r.max_age_years !== null && r.max_age_years !== undefined && !Number.isInteger(r.max_age_years)) {
      out.push(`${name}: max_age_years is not a whole number`);
    }
    const covers = Array.isArray(r.covers) ? (r.covers as unknown[]) : [];
    if (!covers.every((c) => typeof c === 'string' && NEEDS.includes(c as (typeof NEEDS)[number]))) {
      out.push(`${name}: covers ${JSON.stringify(r.covers)} has a value not in NEEDS`);
    }
    const steps = Array.isArray(r.apply_steps) ? r.apply_steps : [];
    if (steps.length === 0 || !r.link) {
      out.push(`${name}: no apply_steps or no link, so the short list cannot say how to apply`);
    }
  }
  if (rows.length === 0) out.push('the catalog has no rows');
  return out;
}

export function selfTest(): number {
  const year = 2026;
  const prog = (
    pid: string,
    opts: { bucket?: string; rule?: string; age?: number | null; reqs?: string[]; covers?: string[] } = {}
  ): Record<string, unknown> => ({
    id: pid,
    program: pid,
    provider: 'Prov',
    bucket: opts.bucket ?? 'incorporated',
    credit_max: 1000,
    covers: opts.covers ?? ['gpu'],
    requirements: opts.reqs ?? [],
    max_age_years: opts.age ?? null,
    funding_rule: opts.rule ?? 'none',
    link: 'https://example.com/apply',
    apply_steps: ['Read the page.', 'Apply.'],
    source: 'https://example.com',
    checked: '2026-11-02',
  });

  const catalog = {
    rows: [
      prog('company'),
      prog('young', { age: 5 }),
      prog('pre-b', { rule: 'pre-Series B', age: 10 }),
      prog('for-profit', { reqs: ['Privately held and for-profit'] }),
      prog('nonprofit-ok', { reqs: ['Registered in the US as a corporation, LLC or LP (nonprofits welcome)'] }),
      prog('ai-only', { reqs: ['AI is core to the primary product'] }),
      prog('place', { reqs: ['Headquartered in a country where Azure is available'] }),
      prog('vc-network', { bucket: 'funded_or_partner', rule: 'VC from a partner network' }),
      prog('code', { bucket: 'funded_or_partner', rule: 'partner or accelerator code' }),
      prog('invite', { bucket: 'funded_or_partner', rule: 'invite or selection' }),
      prog('raised-1m', { bucket: 'funded_or_partner', rule: 'raised over $1M' }),
      prog('series', { bucket: 'funded_or_partner', rule: 'recent Series A to E round' }),
      prog('funded-pre-b', { bucket: 'funded_or_partner', rule: 'pre-Series B' }),
      prog('no-equity', { rule: 'no equity funding allowed' }),
      prog('mystery', { rule: 'a rule nobody wrote down' }),
      prog('selective', { reqs: ['Selective: the provider cannot accept every applicant'] }),
      prog('history', { reqs: ['First-time applicant (never approved into the program before)'] }),
      prog('invites', { reqs: ['Apply; the provider invites a select group of builders'] }),
      prog('reviews', { reqs: ['We review every application before approving it'] }),
      prog('select-partner', { reqs: ['Affiliation with a select Notion startup partner for the 6-month offer'] }),
      prog('accepted-into', { reqs: ['Accepted into NVIDIA Inception (so incorporated)'] }),
      prog('approved-partner', { reqs: ['Raised at least $5M from an approved Nebius VC partner'] }),
      prog('cpu-only', { covers: ['cpu', 'other'] }),
    ],
  };

  const good = {
    stage: 'pre-seed',
    funding_usd: 0,
    incorporated: true,
    for_profit: true,
    founded_year: 2025,
    industry: ['ai'],
    location: { country: 'US', region: 'Colorado' },
    partner: { type: 'none' },
  };
  const badProfile = {
    stage: 'series-c',
    funding_usd: 900000,
    incorporated: false,
    for_profit: false,
    founded_year: 2006,
    industry: [],
    location: { country: 'US' },
    partner: { type: 'none' },
  };
  const blank = {};
  const withVc = { ...good, stage: 'series-a', funding_usd: 2_000_000, partner: { type: 'vc', name: 'A Fund' } };
  const withAccel = { ...good, stage: 'seed', funding_usd: 500_000, partner: { type: 'accelerator', name: 'A' } };
  const gpu = { ...good, needs: ['gpu'] };

  const want: Record<string, Record<string, 'yes' | 'check' | 'no'>> = {
    good: {
      company: 'yes',
      young: 'yes',
      'pre-b': 'yes',
      'for-profit': 'yes',
      'nonprofit-ok': 'check',
      'ai-only': 'yes',
      place: 'check',
      'vc-network': 'no',
      code: 'no',
      invite: 'check',
      'raised-1m': 'no',
      series: 'no',
      'no-equity': 'yes',
      mystery: 'check',
      'funded-pre-b': 'no',
      selective: 'check',
      history: 'yes',
      invites: 'check',
      reviews: 'check',
      'select-partner': 'check',
      'accepted-into': 'check',
      'approved-partner': 'check',
      'cpu-only': 'yes',
    },
    bad: {
      company: 'no',
      young: 'no',
      'pre-b': 'no',
      'for-profit': 'no',
      'nonprofit-ok': 'no',
      'ai-only': 'no',
      place: 'no',
      'vc-network': 'no',
      code: 'no',
      invite: 'check',
      'raised-1m': 'no',
      series: 'check',
      'no-equity': 'no',
      mystery: 'no',
      'funded-pre-b': 'no',
    },
    blank: {
      company: 'check',
      young: 'check',
      'pre-b': 'check',
      'for-profit': 'check',
      code: 'no',
      'raised-1m': 'check',
      'no-equity': 'check',
      'funded-pre-b': 'check',
    },
    with_vc: {
      'vc-network': 'check',
      code: 'check',
      'raised-1m': 'check',
      series: 'check',
      'pre-b': 'yes',
      'no-equity': 'no',
      'funded-pre-b': 'check',
    },
    with_accelerator: { 'vc-network': 'check', code: 'check', 'funded-pre-b': 'check' },
    gpu: { company: 'yes', 'cpu-only': 'no' },
  };
  const profiles: Record<string, unknown> = {
    good,
    bad: badProfile,
    blank,
    with_vc: withVc,
    with_accelerator: withAccel,
    gpu,
  };

  const cases: [string, boolean][] = [];
  for (const [pname, expect] of Object.entries(want)) {
    const got = Object.fromEntries(matchCatalog(catalog, profiles[pname], year).map((r) => [r.id, r]));
    for (const [pid, verdict] of Object.entries(expect)) {
      const ok = got[pid]?.verdict === verdict;
      cases.push([`${pname} profile, ${pid}: ${verdict}${ok ? '' : ` (got ${got[pid]?.verdict})`}`, ok]);
    }
  }

  const gotGood = Object.fromEntries(matchCatalog(catalog, good, year).map((r) => [r.id, r]));
  cases.push([
    'acceptance into another program names that program, not the provider',
    Boolean(gotGood['accepted-into']?.reasons.some((w) => w.includes('NVIDIA Inception, which decides'))) &&
      !gotGood['accepted-into']?.reasons.some((w) => w.includes('Prov decides')),
  ]);
  cases.push([
    'an approved or select partner names that partner',
    Boolean(gotGood['approved-partner']?.reasons.some((w) => w.includes('approved Nebius VC partner'))) &&
      Boolean(gotGood['select-partner']?.reasons.some((w) => w.includes('needs a select Notion startup partner'))),
  ]);
  cases.push([
    'every result carries the apply link and steps',
    Object.values(gotGood).every((r) => Boolean(r.apply_link) && r.apply_steps.length > 0),
  ]);

  const gpuText = report(matchCatalog(catalog, gpu, year), '2026-11-02', true);
  cases.push(['an incorporated profile gets no pylon pointer', !gpuText.includes(NO_COMPANY)]);
  for (const [label, inc] of [
    ['not incorporated', false],
    ['blank incorporated', null],
  ] as const) {
    const firstLine = report(matchCatalog(catalog, { ...good, incorporated: inc }, year), '2026-11-02', inc).split('\n')[0];
    cases.push([`a ${label} profile's short list opens with the pylon pointer`, firstLine === NO_COMPANY]);
  }
  cases.push([
    'the short list prints numbered steps and the apply link',
    gpuText.includes('    1. Read the page.') && gpuText.includes('apply: https://example.com/apply'),
  ]);
  cases.push([
    'the short list names a non-match on one line with its reason',
    gpuText.includes('- Prov: cpu-only: covers cpu, other; the profile needs gpu'),
  ]);

  const allBad = matchCatalog(catalog, badProfile, year);
  cases.push(['every result carries reasons and a source', allBad.every((r) => r.reasons.length > 0 && Boolean(r.source))]);
  cases.push([
    "a 'no' quotes the requirement it failed",
    allBad.filter((r) => r.id === 'for-profit').some((r) => r.reasons.some((w) => w.includes('"Privately held and for-profit"'))),
  ]);

  const badProfiles: [string, Record<string, unknown>][] = [
    ['an unknown stage', { stage: 'series-z' }],
    ['a string amount', { funding_usd: '1M' }],
    ['an unknown partner type', { partner: { type: 'friend' } }],
    ['a yes/no field given as text', { incorporated: 'yes' }],
    ['a founding year in the future', { founded_year: year + 1 }],
    ['a founding year before 1900', { founded_year: 1899 }],
    ['an unknown need', { needs: ['quantum'] }],
    ['needs given as text', { needs: 'gpu' }],
  ];
  for (const [name, prof] of badProfiles) {
    let refused = false;
    try {
      matchCatalog(catalog, prof, year);
    } catch (err) {
      refused = err instanceof Usage;
    }
    cases.push([`${name} is refused (exit 2)`, refused]);
  }

  const findings = checkCatalog(catalog);
  cases.push(['--check-catalog flags an unknown funding rule', findings.some((f) => f.includes('mystery'))]);
  cases.push([
    '--check-catalog passes the known rows',
    findings.length === 1 && checkCatalog({ rows: catalog.rows.filter((r) => r.id !== 'mystery') }).length === 0,
  ]);
  cases.push([
    '--check-catalog flags a missing field',
    checkCatalog({ rows: [{ id: 'x', bucket: 'incorporated' }] }).some((f) => f.includes('missing')),
  ]);
  cases.push([
    '--check-catalog flags a row with no apply steps',
    checkCatalog({ rows: [prog('x', { reqs: [] })].map((r) => ({ ...r, apply_steps: [] })) }).some((f) =>
      f.includes('no apply_steps')
    ),
  ]);
  cases.push([
    '--check-catalog flags an unknown cover',
    checkCatalog({ rows: [prog('x', { covers: ['tpu'] })] }).some((f) => f.includes('covers')),
  ]);

  let wrong = 0;
  for (const [name, ok] of cases) {
    if (!ok) wrong += 1;
    console.log(`self-test: ${ok ? 'ok   ' : 'WRONG'} ${name}`);
  }
  console.log(`self-test: ${cases.length - wrong} of ${cases.length} cases behave`);
  return wrong > 0 ? 1 : 0;
}

function main(argv: readonly string[]): number {
  const args = argv.slice(2);
  try {
    if (args.length === 1 && args[0] === '--self-test') return selfTest();
    if (args.length === 1 && args[0] === '--check-catalog') {
      const out = checkCatalog(loadJson(CATALOG_PATH, 'catalog'));
      for (const line of out) console.log(`match: ${line}`);
      console.log(out.length === 0 ? 'match: the catalog is readable' : `match: ${out.length} finding(s)`);
      return out.length > 0 ? 1 : 0;
    }
    if (
      (args.length === 1 || (args.length === 2 && args[1] === '--json')) &&
      args[0] &&
      !args[0].startsWith('--')
    ) {
      const catalog = loadJson(CATALOG_PATH, 'catalog');
      const profile = loadJson(args[0], 'profile');
      const results = matchCatalog(catalog, profile, new Date().getUTCFullYear());
      if (args[1] === '--json') {
        console.log(JSON.stringify(results, null, 2));
      } else {
        process.stdout.write(report(results, catalog.checked, (profile as Record<string, unknown>).incorporated));
      }
      return 0;
    }
    console.log('Usage: node match/match.ts [PROFILE.json [--json] | --check-catalog | --self-test]');
    return 2;
  } catch (err) {
    if (err instanceof Usage) {
      console.log(`match: ${err.message}`);
      return 2;
    }
    throw err;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv);
}
