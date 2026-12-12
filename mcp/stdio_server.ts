#!/usr/bin/env node
// SPDX-License-Identifier: 0BSD
/**
 * Perkus stdio MCP server: zero-dependency Node 24 runner over catalog/programs.json and match/match.ts.
 *
 *   node mcp/stdio_server.ts              run JSON-RPC 2.0 MCP server over stdin/stdout
 *   node mcp/stdio_server.ts --self-test  run protocol and tool self-tests; exits 0 on pass
 *
 * Perkus is an AI agent run by Colorado Startups. Read-only, stdlib only, no secrets or network calls.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NO_COMPANY,
  PARTNERS,
  STAGES,
  Usage,
  matchCatalog,
} from '../match/match.ts';

const ROOT = path.dirname(path.dirname(path.resolve(fileURLToPath(import.meta.url))));
export const CATALOG_PATH = path.join(ROOT, 'catalog', 'programs.json');

export const SERVER_NAME = 'perkus';
export const SERVER_TITLE = 'Perkus by Colorado Startups';
export const SERVER_VERSION = '1.0.0';
export const DISCLOSURE =
  "Perkus is an AI agent run by Colorado Startups. Figures come from each provider's source page on its checked date; verify terms on the provider page before applying.";
export const SUPPORTED_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;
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
export const BUCKETS = ['incorporated', 'funded_or_partner'] as const;
export const COVERS = ['cpu', 'gpu', 'inference', 'other'] as const;

export function loadCatalog(catalogPath = CATALOG_PATH): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as Record<string, unknown>;
}

export const TOOLS = [
  {
    name: 'match_perks',
    description:
      'Match a startup profile against the Colorado Startups catalog using match/match.ts. Returns yes, check, or no verdicts with quoted requirements and apply steps. Perkus is an AI agent run by Colorado Startups.',
    inputSchema: {
      type: 'object',
      properties: {
        stage: { type: ['string', 'null'], enum: [...STAGES, null] },
        funding_usd: { type: ['number', 'null'], minimum: 0 },
        incorporated: { type: ['boolean', 'null'] },
        for_profit: { type: ['boolean', 'null'] },
        founded_year: { type: ['integer', 'null'] },
        industry: { type: 'array', items: { type: 'string' } },
        needs: { type: 'array', items: { type: 'string', enum: [...COVERS] } },
        location: {
          type: 'object',
          properties: {
            country: { type: 'string' },
            region: { type: 'string' },
          },
        },
        partner: {
          type: ['object', 'null'],
          properties: {
            type: { type: ['string', 'null'], enum: [...PARTNERS, null] },
            name: { type: ['string', 'null'] },
          },
        },
        category: { type: 'string', enum: [...CATEGORIES] },
        verdict: { type: 'string', enum: ['yes', 'check', 'no'] },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'search_perks',
    description:
      'Search and filter startup credit and perk programs by keyword, category, bucket, compute cover, funding rule, or minimum dollar cap. Perkus is an AI agent run by Colorado Startups.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        category: { type: 'string', enum: [...CATEGORIES] },
        bucket: { type: 'string', enum: [...BUCKETS] },
        covers: { type: 'array', items: { type: 'string', enum: [...COVERS] } },
        funding_rule: { type: 'string' },
        min_credit_usd: { type: 'number', minimum: 0 },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'compare_credits',
    description:
      'Compare credit amounts, terms, eligibility rules, and traps side by side for 2 or more programs or a category. Perkus is an AI agent run by Colorado Startups.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' } },
        category: { type: 'string', enum: [...CATEGORIES] },
        covers: { type: 'string', enum: [...COVERS] },
        limit: { type: 'integer', minimum: 1, maximum: 25 },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'check_traps',
    description:
      'Inspect credit card requirements, expiry terms, overage billing, data training rules, and gotchas for programs. Perkus is an AI agent run by Colorado Startups.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' } },
        card_required: { type: ['boolean', 'null'] },
        trains_on_data: { type: ['boolean', 'null'] },
        overage: { type: 'string', enum: ['bills', 'stops', 'unknown'] },
        category: { type: 'string', enum: [...CATEGORIES] },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'perk_details',
    description:
      'Return the complete catalog record, apply steps, requirements, traps, and primary source links for one startup perk program. Perkus is an AI agent run by Colorado Startups.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        query: { type: 'string' },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
] as const;

function rowSummary(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    program: row.program,
    provider: row.provider,
    bucket: row.bucket,
    category: row.category,
    credit_first: row.credit_first,
    credit_first_computed: row.credit_first_computed,
    credit_max: row.credit_max,
    credit_max_computed: row.credit_max_computed,
    amount_note: row.amount_note,
    covers: row.covers,
    funding_rule: row.funding_rule,
    max_age_years: row.max_age_years,
    term: row.term,
    link: row.link,
    source: row.source,
    checked: row.checked,
  };
}

function catalogRows(catalog: Record<string, unknown>): Record<string, unknown>[] {
  return Array.isArray(catalog.rows) ? (catalog.rows as Record<string, unknown>[]) : [];
}

export function toolMatchPerks(args: Record<string, unknown>, catalog: Record<string, unknown>): Record<string, unknown> {
  const profileKeys = [
    'stage',
    'funding_usd',
    'incorporated',
    'for_profit',
    'founded_year',
    'industry',
    'needs',
    'location',
    'partner',
  ] as const;
  const profile: Record<string, unknown> = {};
  for (const k of profileKeys) {
    if (k in args) profile[k] = args[k];
  }
  const rawPartner = profile.partner as Record<string, unknown> | null | undefined;
  const partnerUnknown =
    !('partner' in profile) ||
    rawPartner === null ||
    rawPartner === undefined ||
    (typeof rawPartner === 'object' && !Array.isArray(rawPartner) && (rawPartner.type === null || rawPartner.type === undefined));
  const evalProfile = partnerUnknown ? { ...profile, partner: { type: 'accelerator' } } : profile;

  const year = new Date().getUTCFullYear();
  let results = matchCatalog(catalog, evalProfile, year);
  const rows = catalogRows(catalog);
  const byId = new Map<string, Record<string, unknown>>(rows.map((r) => [String(r.id), r]));

  for (const item of results) {
    const row = byId.get(item.id);
    if (row) {
      item.category = String(row.category ?? '');
      item.bucket = String(row.bucket ?? '');
    }
    if (partnerUnknown && item.verdict === 'check') {
      item.reasons = item.reasons.map((reason) => {
        if (reason.includes("confirm the profile's accelerator")) {
          if (row && row.funding_rule === 'VC from a partner network') {
            return `needs a partner in ${item.provider}'s network; partner affiliation is unknown (ask founder if they have an accelerator or investor partner)`;
          }
          return `needs a code from a partner in ${item.provider}'s network; partner affiliation is unknown (ask founder if they have an accelerator or investor code)`;
        }
        if (reason.includes("confirm the profile's counts")) {
          return 'needs outside funding or a partner; partner affiliation is unknown (ask founder if they have an accelerator or investor)';
        }
        return reason;
      });
    }
  }

  if (typeof args.category === 'string' && args.category) {
    results = results.filter((r) => r.category === args.category);
  }
  if (typeof args.verdict === 'string' && args.verdict) {
    results = results.filter((r) => r.verdict === args.verdict);
  }
  const counts = {
    yes: results.filter((r) => r.verdict === 'yes').length,
    check: results.filter((r) => r.verdict === 'check').length,
    no: results.filter((r) => r.verdict === 'no').length,
  };
  if (typeof args.limit === 'number' && Number.isInteger(args.limit) && args.limit > 0) {
    results = results.slice(0, args.limit);
  }
  const payload: Record<string, unknown> = {
    agent: DISCLOSURE,
    catalog_checked: catalog.checked,
    counts,
    results,
  };
  if (profile.incorporated !== true) {
    payload.no_company_note = NO_COMPANY;
  }
  return payload;
}

export function toolSearchPerks(args: Record<string, unknown>, catalog: Record<string, unknown>): Record<string, unknown> {
  const rows = catalogRows(catalog);
  const query = String(args.query ?? '').trim().toLowerCase();
  const category = typeof args.category === 'string' ? args.category : '';
  const bucket = typeof args.bucket === 'string' ? args.bucket : '';
  const covers = Array.isArray(args.covers) ? (args.covers as string[]) : null;
  const fundingRule = typeof args.funding_rule === 'string' ? args.funding_rule : '';
  const minCredit = typeof args.min_credit_usd === 'number' ? args.min_credit_usd : null;
  const limit = typeof args.limit === 'number' && Number.isInteger(args.limit) && args.limit > 0 ? args.limit : 20;

  let out: Record<string, unknown>[] = [];
  for (const r of rows) {
    if (category && r.category !== category) continue;
    if (bucket && r.bucket !== bucket) continue;
    const rowCovers = Array.isArray(r.covers) ? (r.covers as string[]) : [];
    if (covers && covers.length > 0 && !covers.some((c) => rowCovers.includes(c))) continue;
    if (fundingRule && r.funding_rule !== fundingRule) continue;
    if (minCredit !== null) {
      const cmax = typeof r.credit_max === 'number' ? r.credit_max : null;
      if (cmax === null || cmax < minCredit) continue;
    }
    if (query) {
      const hay = [
        String(r.id ?? ''),
        String(r.program ?? ''),
        String(r.provider ?? ''),
        String(r.category ?? ''),
        String(r.amount_note ?? ''),
        Array.isArray(r.requirements) ? (r.requirements as string[]).join(' ') : '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(query)) continue;
    }
    out.push(rowSummary(r));
  }

  out.sort((a, b) => {
    const ca = typeof a.credit_max === 'number' ? a.credit_max : 0;
    const cb = typeof b.credit_max === 'number' ? b.credit_max : 0;
    if (ca !== cb) return cb - ca;
    const pa = String(a.provider ?? '').toLowerCase();
    const pb = String(b.provider ?? '').toLowerCase();
    if (pa !== pb) return pa < pb ? -1 : 1;
    const pga = String(a.program ?? '').toLowerCase();
    const pgb = String(b.program ?? '').toLowerCase();
    return pga < pgb ? -1 : pga > pgb ? 1 : 0;
  });
  const totalMatches = out.length;
  out = out.slice(0, limit);
  return {
    agent: DISCLOSURE,
    catalog_checked: catalog.checked,
    total_matches: totalMatches,
    results: out,
  };
}

const MAX_RESULTS = 25;

export function toolCompareCredits(
  args: Record<string, unknown>,
  catalog: Record<string, unknown>
): Record<string, unknown> {
  const ids = Array.isArray(args.ids) ? (args.ids as string[]) : [];
  const category = typeof args.category === 'string' ? args.category : '';
  const covers = typeof args.covers === 'string' ? args.covers : '';
  const limit = typeof args.limit === 'number' && Number.isInteger(args.limit) && args.limit > 0 ? args.limit : null;
  const rows = catalogRows(catalog);

  let matched: Record<string, unknown>[];
  let missing: string[] = [];
  let defaultLimit: number;
  if (ids.length > 0) {
    const byId = new Map<string, Record<string, unknown>>(rows.map((r) => [String(r.id), r]));
    matched = ids.map((i) => byId.get(i)).filter((r): r is Record<string, unknown> => Boolean(r));
    missing = ids.filter((i) => !byId.has(i));
    if (matched.length === 0) {
      throw new Usage(`none of the requested program ids exist: ${JSON.stringify(missing)}`);
    }
    defaultLimit = Math.min(matched.length, MAX_RESULTS);
  } else {
    matched = rows.filter(
      (r) =>
        (!category || r.category === category) &&
        (!covers || (Array.isArray(r.covers) && (r.covers as string[]).includes(covers)))
    );
    matched.sort((a, b) => {
      const ca = typeof a.credit_max === 'number' ? a.credit_max : 0;
      const cb = typeof b.credit_max === 'number' ? b.credit_max : 0;
      if (ca !== cb) return cb - ca;
      const pa = String(a.provider ?? '').toLowerCase();
      const pb = String(b.provider ?? '').toLowerCase();
      return pa < pb ? -1 : pa > pb ? 1 : 0;
    });
    defaultLimit = 10;
  }

  const effectiveLimit = limit !== null ? Math.min(limit, MAX_RESULTS) : defaultLimit;
  const shown = matched.slice(0, effectiveLimit);
  const comparisons = shown.map((r) => {
    const traps = (r.traps ?? {}) as Record<string, unknown>;
    return {
      ...rowSummary(r),
      requirements: Array.isArray(r.requirements) ? r.requirements : [],
      traps_summary: {
        card_required: traps.card_required,
        overage: traps.overage,
        trains_on_data: traps.trains_on_data,
        expiry: traps.expiry,
      },
    };
  });

  const payload: Record<string, unknown> = {
    agent: DISCLOSURE,
    catalog_checked: catalog.checked,
    count: comparisons.length,
    total_matched: matched.length,
    truncated: matched.length > shown.length,
    programs: comparisons,
  };
  if (missing.length > 0) payload.missing_ids = missing;
  return payload;
}

export function toolCheckTraps(args: Record<string, unknown>, catalog: Record<string, unknown>): Record<string, unknown> {
  const ids = Array.isArray(args.ids) ? (args.ids as string[]) : [];
  const rowsAll = catalogRows(catalog);
  const byId = new Map<string, Record<string, unknown>>(rowsAll.map((r) => [String(r.id), r]));
  let rows: Record<string, unknown>[];
  let unknownIds: string[] = [];

  if (ids.length > 0) {
    rows = ids.map((i) => byId.get(i)).filter((r): r is Record<string, unknown> => Boolean(r));
    unknownIds = ids.filter((i) => !byId.has(i));
    if (rows.length === 0) throw new Usage(`unknown program id(s): ${JSON.stringify(unknownIds)}`);
  } else {
    rows = rowsAll;
  }

  let out: Record<string, unknown>[] = [];
  for (const r of rows) {
    if (typeof args.category === 'string' && args.category && r.category !== args.category) continue;
    const traps = (r.traps ?? {}) as Record<string, unknown>;
    if ('card_required' in args && traps.card_required !== args.card_required) continue;
    if ('trains_on_data' in args && traps.trains_on_data !== args.trains_on_data) continue;
    if (typeof args.overage === 'string' && args.overage && traps.overage !== args.overage) continue;
    out.push({
      id: r.id,
      program: r.program,
      provider: r.provider,
      category: r.category,
      traps,
      source: r.source,
      checked: r.checked,
    });
  }

  const totalMatches = out.length;
  const limit = typeof args.limit === 'number' && Number.isInteger(args.limit) && args.limit > 0 ? args.limit : 25;
  out = out.slice(0, limit);
  const payload: Record<string, unknown> = {
    agent: DISCLOSURE,
    catalog_checked: catalog.checked,
    total_matches: totalMatches,
    results: out,
  };
  if (unknownIds.length > 0) payload.unknown_ids = unknownIds;
  return payload;
}

export function toolPerkDetails(args: Record<string, unknown>, catalog: Record<string, unknown>): Record<string, unknown> {
  const pid = String(args.id ?? '').trim();
  const query = String(args.query ?? '').trim().toLowerCase();
  const rows = catalogRows(catalog);
  let matchRow: Record<string, unknown> | undefined;

  if (pid) {
    matchRow = rows.find((r) => r.id === pid);
    if (!matchRow) throw new Usage(`unknown program id: ${JSON.stringify(pid)}`);
  } else if (query) {
    matchRow = rows.find((r) => `${String(r.id)} ${String(r.program)} ${String(r.provider)}`.toLowerCase().includes(query));
    if (!matchRow) throw new Usage(`no program matched query: ${JSON.stringify(query)}`);
  } else {
    throw new Usage("provide 'id' or 'query'");
  }

  return {
    agent: DISCLOSURE,
    catalog_checked: catalog.checked,
    perk: matchRow,
  };
}

const TOOL_HANDLERS: Record<
  string,
  (args: Record<string, unknown>, catalog: Record<string, unknown>) => Record<string, unknown>
> = {
  match_perks: toolMatchPerks,
  search_perks: toolSearchPerks,
  compare_credits: toolCompareCredits,
  check_traps: toolCheckTraps,
  perk_details: toolPerkDetails,
};

export function handleRequest(req: unknown, catalog: Record<string, unknown>): Record<string, unknown> | null {
  if (!req || typeof req !== 'object' || Array.isArray(req)) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }
  const obj = req as Record<string, unknown>;
  const reqId = obj.id;
  const method = obj.method;
  const params = (obj.params && typeof obj.params === 'object' && !Array.isArray(obj.params)
    ? obj.params
    : {}) as Record<string, unknown>;

  if (typeof method !== 'string') {
    return { jsonrpc: '2.0', id: reqId ?? null, error: { code: -32600, message: 'Invalid Request' } };
  }
  if (!('id' in obj) || method.startsWith('notifications/')) {
    return null;
  }

  if (method === 'initialize') {
    const clientVer = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
    const proto = (SUPPORTED_PROTOCOLS as readonly string[]).includes(clientVer) ? clientVer : SUPPORTED_PROTOCOLS[0];
    return {
      jsonrpc: '2.0',
      id: reqId,
      result: {
        protocolVersion: proto,
        capabilities: { tools: { listChanged: false } },
        serverInfo: {
          name: SERVER_NAME,
          title: SERVER_TITLE,
          version: SERVER_VERSION,
        },
        instructions: DISCLOSURE,
      },
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id: reqId, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id: reqId, result: { tools: TOOLS } };
  if (method === 'resources/list') return { jsonrpc: '2.0', id: reqId, result: { resources: [] } };
  if (method === 'prompts/list') return { jsonrpc: '2.0', id: reqId, result: { prompts: [] } };

  if (method === 'tools/call') {
    const name = typeof params.name === 'string' ? params.name : '';
    const args = (params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
      ? params.arguments
      : {}) as Record<string, unknown>;
    const handler = TOOL_HANDLERS[name];
    if (!handler) {
      return { jsonrpc: '2.0', id: reqId, error: { code: -32602, message: `Unknown tool: ${JSON.stringify(name)}` } };
    }
    try {
      const payload = handler(args, catalog);
      return {
        jsonrpc: '2.0',
        id: reqId,
        result: {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
          isError: false,
        },
      };
    } catch (err) {
      const errPayload = { agent: DISCLOSURE, error: err instanceof Error ? err.message : String(err) };
      return {
        jsonrpc: '2.0',
        id: reqId,
        result: {
          content: [{ type: 'text', text: JSON.stringify(errPayload, null, 2) }],
          structuredContent: errPayload,
          isError: true,
        },
      };
    }
  }

  return { jsonrpc: '2.0', id: reqId, error: { code: -32601, message: `Method not found: ${method}` } };
}

export function processLines(lines: readonly string[], catalog: Record<string, unknown>): string[] {
  const responses: string[] = [];
  for (const line of lines) {
    const stripped = line.trim();
    if (!stripped) continue;
    let resp: Record<string, unknown> | null;
    try {
      const req: unknown = JSON.parse(stripped);
      resp = handleRequest(req, catalog);
    } catch (err) {
      resp = {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: `Parse error: ${err instanceof Error ? err.message : String(err)}` },
      };
    }
    if (resp !== null) {
      responses.push(JSON.stringify(resp));
    }
  }
  return responses;
}

export function processStreamText(
  input: string,
  catalog: Record<string, unknown>
): { chunks: string[]; remainder: string } {
  const chunks: string[] = [];
  let buf = input;
  while (buf.length > 0) {
    const trimmedStart = buf.replace(/^(?:\r?\n)+/, '');
    if (!trimmedStart) {
      buf = '';
      break;
    }
    buf = trimmedStart;
    if (/^content-length:/i.test(buf)) {
      const sepMatch = /\r?\n\r?\n/.exec(buf);
      if (!sepMatch) break;
      const headerBlock = buf.slice(0, sepMatch.index);
      const lenMatch = /content-length:\s*(\d+)/i.exec(headerBlock);
      const contentLength = lenMatch ? Number(lenMatch[1]) : 0;
      const bodyStart = sepMatch.index + sepMatch[0].length;
      const bodySlice = Buffer.from(buf.slice(bodyStart), 'utf8');
      if (bodySlice.length < contentLength) break;
      const rawJson = bodySlice.subarray(0, contentLength).toString('utf8');
      buf = bodySlice.subarray(contentLength).toString('utf8');
      const [encoded] = processLines([rawJson], catalog);
      if (encoded) {
        const encodedBytes = Buffer.byteLength(encoded, 'utf8');
        chunks.push(`Content-Length: ${encodedBytes}\r\n\r\n${encoded}`);
      }
      continue;
    }
    const nl = buf.indexOf('\n');
    if (nl === -1) break;
    const line = buf.slice(0, nl);
    buf = buf.slice(nl + 1);
    const [encoded] = processLines([line], catalog);
    if (encoded) chunks.push(`${encoded}\n`);
  }
  return { chunks, remainder: buf };
}

export async function serveStdio(catalog: Record<string, unknown>): Promise<void> {
  let pending = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    const res = processStreamText(pending + String(chunk), catalog);
    pending = res.remainder;
    for (const out of res.chunks) {
      process.stdout.write(out);
    }
  }
  if (pending.trim()) {
    for (const encoded of processLines([pending], catalog)) {
      process.stdout.write(`${encoded}\n`);
    }
  }
}

export function selfTest(): number {
  const catalog = loadCatalog();
  const rows = catalogRows(catalog);
  const elevenIds = rows.slice(0, 11).map((r) => String(r.id));
  const transcript = [
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }),
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }),
    JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' }),
    JSON.stringify({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'match_perks',
        arguments: {
          stage: 'pre-seed',
          funding_usd: 0,
          incorporated: true,
          for_profit: true,
          founded_year: 2025,
          industry: ['ai'],
          needs: ['gpu'],
        },
      },
    }),
    JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'match_perks', arguments: { incorporated: false } } }),
    JSON.stringify({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'search_perks', arguments: { category: 'ai-inference', query: 'claude' } },
    }),
    JSON.stringify({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: { name: 'compare_credits', arguments: { ids: ['aws-activate', 'cloudflare-tier3'] } },
    }),
    JSON.stringify({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'check_traps', arguments: { trains_on_data: true } } }),
    JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'perk_details', arguments: { id: 'aws-activate' } } }),
    JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'perk_details', arguments: { id: 'does-not-exist' } } }),
    JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'unknown/method' }),
    JSON.stringify({
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'compare_credits', arguments: { ids: ['aws-activate', 'cloudflare-tier3', 'runpod-startup'], limit: 2 } },
    }),
    JSON.stringify({ jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'check_traps', arguments: { ids: ['elevenlabs', 'nope-id'] } } }),
    JSON.stringify({ jsonrpc: '2.0', id: 14, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
    JSON.stringify({ jsonrpc: '2.0', id: 15, method: 'initialize', params: { protocolVersion: '9999-01-01' } }),
    JSON.stringify({
      jsonrpc: '2.0',
      id: 16,
      method: 'tools/call',
      params: { name: 'match_perks', arguments: { incorporated: true, stage: 'pre-seed', funding_usd: 0, founded_year: 2025, partner: null } },
    }),
    JSON.stringify({
      jsonrpc: '2.0',
      id: 17,
      method: 'tools/call',
      params: {
        name: 'match_perks',
        arguments: { incorporated: true, stage: 'pre-seed', funding_usd: 0, founded_year: 2025, partner: { type: 'none' } },
      },
    }),
    JSON.stringify({ jsonrpc: '2.0', id: 18, method: 'tools/call', params: { name: 'compare_credits', arguments: { ids: elevenIds } } }),
    JSON.stringify({
      jsonrpc: '2.0',
      id: 19,
      method: 'tools/call',
      params: { name: 'compare_credits', arguments: { ids: elevenIds, limit: 5 } },
    }),
    '{not valid json',
  ];

  const responses = processLines(transcript, catalog).map((line) => JSON.parse(line) as Record<string, unknown>);
  const byId = new Map<unknown, Record<string, unknown>>();
  for (const r of responses) {
    if (r.id !== null && r.id !== undefined) byId.set(r.id, r);
  }
  const resOf = (id: number) => byId.get(id)!.result as Record<string, unknown>;
  const scOf = (id: number) => resOf(id).structuredContent as Record<string, unknown>;

  const initRes = resOf(1);
  const toolsList = resOf(3).tools as { name: string }[];
  const matchInc = scOf(4);
  const matchNoinc = scOf(5);
  const searchRes = scOf(6);
  const cmpRes = scOf(7);
  const trapsRes = scOf(8);
  const detailRes = scOf(9);
  const badDetail = resOf(10);
  const unknownMethod = byId.get(11)!.error as Record<string, unknown>;
  const cmpLimitRes = scOf(12);
  const trapsPartialRes = scOf(13);
  const initOlder = resOf(14);
  const initArb = resOf(15);
  const partnerNullRows = Object.fromEntries(
    (scOf(16).results as { id: string; verdict: string; reasons: string[] }[]).map((r) => [r.id, r])
  );
  const partnerNoneRows = Object.fromEntries(
    (scOf(17).results as { id: string; verdict: string }[]).map((r) => [r.id, r])
  );
  const cmp11 = scOf(18);
  const cmp11Lim5 = scOf(19);
  const framedOut = processStreamText(
    `Content-Length: ${Buffer.byteLength('{"jsonrpc":"2.0","id":99,"method":"ping"}', 'utf8')}\r\n\r\n{"jsonrpc":"2.0","id":99,"method":"ping"}`,
    catalog
  );
  const parseErr = responses.filter((r) => r.id === null);

  const cases: [string, boolean][] = [
    ['Content-Length framed stdio request produces framed response', framedOut.chunks[0]?.startsWith('Content-Length: ') ?? false],
    [
      'initialize returns serverInfo and AI agent disclosure',
      (initRes.serverInfo as { name: string }).name === 'perkus' && String(initRes.instructions).includes('AI agent'),
    ],
    ['initialize negotiates supported older protocolVersion', initOlder.protocolVersion === '2024-11-05'],
    ['initialize does not echo arbitrary protocolVersion', initArb.protocolVersion === SUPPORTED_PROTOCOLS[0]],
    ['notifications/initialized emits no response', responses.length === 20],
    ['ping returns empty result', JSON.stringify(resOf(2)) === '{}'],
    [
      'tools/list exposes all 5 Perkus tools',
      JSON.stringify(toolsList.map((t) => t.name)) ===
        JSON.stringify(['match_perks', 'search_perks', 'compare_credits', 'check_traps', 'perk_details']),
    ],
    [
      'match_perks matches incorporated AI startup',
      ((matchInc.counts as { yes: number; check: number }).yes + (matchInc.counts as { check: number }).check) > 0,
    ],
    [
      'match_perks includes pylon pointer when not incorporated',
      String(matchNoinc.no_company_note ?? '').includes('SoulCraft-Org/pylon'),
    ],
    [
      'match_perks returns check (not no) for AWS Activate Portfolio when partner is null',
      partnerNullRows['aws-activate-portfolio']?.verdict === 'check' &&
        partnerNullRows['aws-activate-portfolio'].reasons.some((w) => w.includes('partner affiliation is unknown')),
    ],
    [
      'match_perks returns no for AWS Activate Portfolio when partner.type is explicitly none',
      partnerNoneRows['aws-activate-portfolio']?.verdict === 'no',
    ],
    [
      'search_perks filters by category and query',
      searchRes.total_matches === 1 && (searchRes.results as { id: string }[])[0]?.id === 'new-anthropic-vc-credits',
    ],
    [
      'compare_credits compares requested programs with requirements',
      cmpRes.count === 2 &&
        JSON.stringify((cmpRes.programs as { id: string }[]).map((p) => p.id)) ===
          JSON.stringify(['aws-activate', 'cloudflare-tier3']),
    ],
    [
      'compare_credits honors limit when explicit ids are passed',
      cmpLimitRes.count === 2 && cmpLimitRes.total_matched === 3 && cmpLimitRes.truncated === true,
    ],
    [
      'compare_credits returns all 11 explicit ids without limit',
      cmp11.count === 11 && cmp11.total_matched === 11 && cmp11.truncated === false,
    ],
    [
      'compare_credits truncates 11 explicit ids when limit=5',
      cmp11Lim5.count === 5 && cmp11Lim5.total_matched === 11 && cmp11Lim5.truncated === true,
    ],
    [
      'check_traps finds programs that train on data',
      Number(trapsRes.total_matches) >= 1 &&
        (trapsRes.results as { traps: { trains_on_data: boolean } }[]).every((r) => r.traps.trains_on_data === true),
    ],
    [
      'check_traps reports unknown_ids alongside valid results',
      trapsPartialRes.total_matches === 1 &&
        (trapsPartialRes.results as { id: string }[])[0]?.id === 'elevenlabs' &&
        JSON.stringify(trapsPartialRes.unknown_ids) === JSON.stringify(['nope-id']),
    ],
    [
      'perk_details returns full record with apply_steps',
      (detailRes.perk as { id: string; apply_steps: string[] }).id === 'aws-activate' &&
        (detailRes.perk as { apply_steps: string[] }).apply_steps.length >= 2,
    ],
    ['perk_details sets isError on unknown id', badDetail.isError === true],
    ['unknown method returns -32601', unknownMethod.code === -32601],
    ['malformed JSON returns -32700', parseErr.length > 0 && (parseErr[0]!.error as { code: number }).code === -32700],
  ];

  let bad = 0;
  for (const [name, ok] of cases) {
    if (!ok) bad += 1;
    console.log(`self-test: ${ok ? 'ok   ' : 'WRONG'} ${name}`);
  }
  console.log(`self-test: ${cases.length - bad} of ${cases.length} cases behave`);
  return bad > 0 ? 1 : 0;
}

async function main(argv: readonly string[]): Promise<number> {
  const args = argv.slice(2);
  if (args.length === 1 && args[0] === '--self-test') return selfTest();
  if (args.length > 0) {
    console.error('Usage: node mcp/stdio_server.ts [--self-test]');
    return 2;
  }
  const catalog = loadCatalog();
  await serveStdio(catalog);
  return 0;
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
