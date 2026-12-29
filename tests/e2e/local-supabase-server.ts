import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Pool, Client, type PoolClient } from 'pg';
import { WebSocketServer, WebSocket, type RawData } from 'ws';

const PG_IMAGE = 'docker.io/library/postgres:16-alpine';
const DB_USER = 'postgres';
const DB_PASS = 'postgres';
const DB_NAME = 'seekrs_e2e';

export const DEFAULT_E2E_SUPABASE_PORT = 54321;
export const DEFAULT_E2E_JWT_SECRET =
  'seekrs-e2e-super-secret-jwt-token-with-at-least-32-chars';

export interface E2EPersona {
  key: 'userA' | 'userB' | 'userC';
  id: string;
  email: string;
  displayName: string;
  timezone: string;
  roleLabel: string;
}

export const E2E_PERSONAS: Record<'userA' | 'userB' | 'userC', E2EPersona> = {
  userA: {
    key: 'userA',
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    email: 'owner@e2e.seekrs.app',
    displayName: 'User A Owner',
    timezone: 'America/Los_Angeles',
    roleLabel: 'Squad Owner',
  },
  userB: {
    key: 'userB',
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
    email: 'peer@e2e.seekrs.app',
    displayName: 'User B Peer',
    timezone: 'America/New_York',
    roleLabel: 'Squad Peer',
  },
  userC: {
    key: 'userC',
    id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
    email: 'outsider@e2e.seekrs.app',
    displayName: 'User C Outsider',
    timezone: 'UTC',
    roleLabel: 'Non-Member Outsider',
  },
};

export interface LocalSupabaseOptions {
  port?: number;
  pgPort?: number;
  jwtSecret?: string;
  runtime?: string;
  applySeedSql?: boolean;
  silent?: boolean;
}

export interface LocalSupabaseHandle {
  gatewayUrl: string;
  port: number;
  pgConnectionString: string;
  containerId: string;
  runtime: string;
  anonKey: string;
  serviceRoleKey: string;
  jwtSecret: string;
  storageDir: string;
  pool: Pool;
  personas: typeof E2E_PERSONAS;
  createSessionForUser: (userId: string) => Promise<SessionPayload>;
  seedMockData: () => Promise<void>;
  resetDatabase: (opts?: { applySeedSql?: boolean }) => Promise<void>;
  stop: () => Promise<void>;
}

interface SessionPayload {
  access_token: string;
  token_type: 'bearer';
  expires_in: number;
  expires_at: number;
  refresh_token: string;
  user: SupabaseUserJson;
}

interface SupabaseUserJson {
  id: string;
  aud: string;
  role: string;
  email: string;
  email_confirmed_at: string | null;
  confirmed_at: string | null;
  phone: string;
  app_metadata: Record<string, unknown>;
  user_metadata: Record<string, unknown>;
  identities: Array<Record<string, unknown>>;
  created_at: string;
  updated_at: string;
  is_anonymous: boolean;
}

interface ColumnMeta {
  name: string;
  udtName: string;
  isArray: boolean;
}

interface ForeignKeyMeta {
  constraintName: string;
  sourceTable: string;
  sourceColumns: string[];
  targetTable: string;
  targetColumns: string[];
}

interface RpcArgMeta {
  name: string;
  typeSql: string;
  hasDefault: boolean;
}

interface RpcMeta {
  name: string;
  returnsSet: boolean;
  returnTypeName: string;
  args: RpcArgMeta[];
}

interface SchemaCache {
  tables: Map<string, Map<string, ColumnMeta>>;
  primaryKeys: Map<string, string[]>;
  foreignKeys: ForeignKeyMeta[];
  rpcs: Map<string, RpcMeta>;
}

interface PgChangesSub {
  id: string;
  event: string;
  schema: string;
  table?: string;
  filter?: string;
  select?: string[];
}

interface ChannelSubscription {
  topic: string;
  subTopic: string;
  presenceKey: string;
  presenceEnabled: boolean;
  broadcastSelf: boolean;
  postgresChanges: PgChangesSub[];
}

interface WsClientState {
  id: string;
  ws: WebSocket;
  userId: string | null;
  channels: Map<string, ChannelSubscription>;
}

interface PresenceEntry {
  connId: string;
  key: string;
  phx_ref: string;
  payload: Record<string, unknown>;
}

const REALTIME_TABLES = [
  'jobs',
  'job_pins',
  'job_upvotes',
  'job_member_statuses',
  'mock_proposals',
  'mock_slots',
  'mock_slot_availability',
  'mock_approvals',
  'mock_rubrics',
  'interview_questions',
  'question_progress',
  'question_comments',
  'resume_comments',
  'activity_events',
  'squad_members',
] as const;

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): Buffer {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(b64, 'base64');
}

export function signHs256Jwt(
  payload: Record<string, unknown>,
  secret: string,
): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const sig = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

export function verifyHs256Jwt(
  token: string,
  secret: string,
): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, p, s] = parts;
  if (!h || !p || !s) return null;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest(),
  );
  const sigBuf = Buffer.from(s);
  const expectedBuf = Buffer.from(expectedSig);
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(p).toString('utf8')) as Record<
      string,
      unknown
    >;
    if (
      typeof parsed.exp === 'number' &&
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createGatewayKeys(jwtSecret = DEFAULT_E2E_JWT_SECRET): {
  anonKey: string;
  serviceRoleKey: string;
} {
  const iat = 1700000000;
  const exp = 2000000000;
  return {
    anonKey: signHs256Jwt({ role: 'anon', iss: 'supabase', iat, exp }, jwtSecret),
    serviceRoleKey: signHs256Jwt(
      { role: 'service_role', iss: 'supabase', iat, exp },
      jwtSecret,
    ),
  };
}

function detectContainerRuntime(preferred?: string): string {
  const candidates = preferred
    ? [preferred]
    : process.env.CONTAINER_RUNTIME
      ? [process.env.CONTAINER_RUNTIME]
      : ['docker', 'podman'];

  for (const runtime of candidates) {
    const res = spawnSync(runtime, ['info'], { stdio: 'ignore' });
    if (res.status === 0) {
      return runtime;
    }
  }
  throw new Error(
    'No working container runtime found (tried docker, podman). Set CONTAINER_RUNTIME or start docker/podman.',
  );
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Unable to allocate free port')));
        return;
      }
      const { port } = address;
      server.close(() => resolve(port));
    });
  });
}

async function waitForPostgres(
  connectionString: string,
  timeoutMs = 30000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    const client = new Client({ connectionString });
    try {
      await client.connect();
      await client.query('SELECT 1');
      await client.end();
      return;
    } catch (err) {
      lastError = err;
      try {
        await client.end();
      } catch {
        // ignore
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw new Error(
    `Postgres failed to become ready within ${timeoutMs}ms: ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
  );
}

function sanitizeIdent(ident: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(ident)) {
    throw new Error(`Invalid SQL identifier: ${ident}`);
  }
  return `"${ident}"`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function readBodyBuffer(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody(
  req: IncomingMessage,
): Promise<Record<string, unknown> | Array<Record<string, unknown>> | null> {
  const buf = await readBodyBuffer(req);
  if (buf.length === 0) return null;
  const text = buf.toString('utf8').trim();
  if (!text) return null;
  return JSON.parse(text) as
    | Record<string, unknown>
    | Array<Record<string, unknown>>;
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const payload = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, prefer, range, x-upsert, accept-profile, content-profile',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS',
    'Access-Control-Expose-Headers': 'Content-Range, Preference-Applied',
    ...extraHeaders,
  });
  res.end(payload);
}

function sendEmpty(
  res: ServerResponse,
  status: number,
  extraHeaders: Record<string, string> = {},
): void {
  res.writeHead(status, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, prefer, range, x-upsert, accept-profile, content-profile',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS',
    'Access-Control-Expose-Headers': 'Content-Range, Preference-Applied',
    ...extraHeaders,
  });
  res.end();
}

function parsePgErrorCode(err: unknown): {
  status: number;
  code: string;
  message: string;
  details: string | null;
  hint: string | null;
} {
  const e = err as {
    code?: string;
    message?: string;
    detail?: string;
    hint?: string;
  };
  const pgCode = e?.code ?? 'P0001';
  let status = 400;
  if (pgCode === '42501') status = 403;
  else if (pgCode === 'P0002') status = 404;
  else if (pgCode === '23505') status = 409;
  else if (pgCode === '23503' || pgCode === '23514' || pgCode === '22023')
    status = 400;
  else if (pgCode === '42P01' || pgCode === '42703') status = 400;
  return {
    status,
    code: pgCode,
    message: e?.message ?? 'Database error',
    details: e?.detail ?? null,
    hint: e?.hint ?? null,
  };
}

async function introspectSchema(pool: Pool): Promise<SchemaCache> {
  const tables = new Map<string, Map<string, ColumnMeta>>();
  const colsRes = await pool.query<{
    table_name: string;
    column_name: string;
    udt_name: string;
  }>(`
    SELECT c.table_name, c.column_name, c.udt_name
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
    ORDER BY c.table_name, c.ordinal_position
  `);
  for (const row of colsRes.rows) {
    let colMap = tables.get(row.table_name);
    if (!colMap) {
      colMap = new Map();
      tables.set(row.table_name, colMap);
    }
    const isArray = row.udt_name.startsWith('_');
    colMap.set(row.column_name, {
      name: row.column_name,
      udtName: row.udt_name,
      isArray,
    });
  }

  const primaryKeys = new Map<string, string[]>();
  const pkRes = await pool.query<{
    table_name: string;
    attname: string;
  }>(`
    SELECT cl.relname::text AS table_name, a.attname::text AS attname
    FROM pg_constraint con
    JOIN pg_class cl ON cl.oid = con.conrelid
    JOIN pg_namespace ns ON ns.oid = cl.relnamespace
    JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
    JOIN pg_attribute a ON a.attrelid = cl.oid AND a.attnum = k.attnum
    WHERE ns.nspname = 'public' AND con.contype = 'p'
    ORDER BY cl.relname, k.ord
  `);
  for (const row of pkRes.rows) {
    const existing = primaryKeys.get(row.table_name) ?? [];
    existing.push(row.attname);
    primaryKeys.set(row.table_name, existing);
  }

  const foreignKeys: ForeignKeyMeta[] = [];
  const fkRes = await pool.query<{
    conname: string;
    source_table: string;
    target_table: string;
    source_cols: string[];
    target_cols: string[];
  }>(`
    SELECT
      con.conname::text AS conname,
      src.relname::text AS source_table,
      tgt.relname::text AS target_table,
      ARRAY(
        SELECT a.attname::text
        FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
        JOIN pg_attribute a ON a.attrelid = src.oid AND a.attnum = k.attnum
        ORDER BY k.ord
      ) AS source_cols,
      ARRAY(
        SELECT a.attname::text
        FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, ord)
        JOIN pg_attribute a ON a.attrelid = tgt.oid AND a.attnum = k.attnum
        ORDER BY k.ord
      ) AS target_cols
    FROM pg_constraint con
    JOIN pg_class src ON src.oid = con.conrelid
    JOIN pg_namespace src_ns ON src_ns.oid = src.relnamespace
    JOIN pg_class tgt ON tgt.oid = con.confrelid
    JOIN pg_namespace tgt_ns ON tgt_ns.oid = tgt.relnamespace
    WHERE con.contype = 'f'
      AND src_ns.nspname = 'public'
      AND tgt_ns.nspname = 'public'
    ORDER BY con.conname
  `);
  for (const row of fkRes.rows) {
    foreignKeys.push({
      constraintName: row.conname,
      sourceTable: row.source_table,
      sourceColumns: row.source_cols,
      targetTable: row.target_table,
      targetColumns: row.target_cols,
    });
  }

  const rpcs = new Map<string, RpcMeta>();
  const rpcRes = await pool.query<{
    proname: string;
    proretset: boolean;
    ret_type: string;
    arg_names: string[] | null;
    arg_types: string[] | null;
    pronargdefaults: number;
  }>(`
    SELECT
      p.proname::text AS proname,
      p.proretset,
      format_type(p.prorettype, NULL) AS ret_type,
      p.proargnames::text[] AS arg_names,
      ARRAY(
        SELECT format_type(u.oid, NULL)
        FROM unnest(p.proargtypes) WITH ORDINALITY AS u(oid, ord)
        ORDER BY u.ord
      ) AS arg_types,
      p.pronargdefaults
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
  `);
  for (const row of rpcRes.rows) {
    const argTypes = row.arg_types ?? [];
    const argNames = row.arg_names ?? [];
    const numArgs = argTypes.length;
    const defaultStart = numArgs - (row.pronargdefaults ?? 0);
    const args: RpcArgMeta[] = [];
    for (let i = 0; i < numArgs; i++) {
      args.push({
        name: argNames[i] ?? `arg_${i}`,
        typeSql: argTypes[i] ?? 'text',
        hasDefault: i >= defaultStart,
      });
    }
    rpcs.set(row.proname, {
      name: row.proname,
      returnsSet: row.proretset,
      returnTypeName: row.ret_type,
      args,
    });
  }

  return { tables, primaryKeys, foreignKeys, rpcs };
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depthParen = 0;
  let depthBrace = 0;
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (ch === '"' && input[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      current += ch;
      continue;
    }
    if (!inQuotes) {
      if (ch === '(') depthParen++;
      else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
      else if (ch === '{') depthBrace++;
      else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1);
      else if (ch === ',' && depthParen === 0 && depthBrace === 0) {
        if (current.trim()) parts.push(current.trim());
        current = '';
        continue;
      }
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

interface SelectFieldNode {
  kind: 'wildcard' | 'column';
  name: string;
  alias?: string;
}

interface SelectEmbedNode {
  kind: 'embed';
  alias: string;
  relation: string;
  hint?: string;
  inner: boolean;
  children: Array<SelectFieldNode | SelectEmbedNode>;
}

type SelectAstNode = SelectFieldNode | SelectEmbedNode;

function parseSelectExpression(selectRaw: string): SelectAstNode[] {
  const trimmed = selectRaw.trim();
  if (!trimmed || trimmed === '*') {
    return [{ kind: 'wildcard', name: '*' }];
  }
  const tokens = splitTopLevelCommas(trimmed);
  const nodes: SelectAstNode[] = [];

  for (const token of tokens) {
    const openIdx = token.indexOf('(');
    if (openIdx !== -1 && token.endsWith(')')) {
      const head = token.slice(0, openIdx).trim();
      const body = token.slice(openIdx + 1, -1);

      let alias: string | undefined;
      let relationPart = head;
      const colonIdx = head.indexOf(':');
      if (colonIdx !== -1) {
        alias = head.slice(0, colonIdx).trim();
        relationPart = head.slice(colonIdx + 1).trim();
      }

      const bangParts = relationPart.split('!');
      const relation = (bangParts[0] ?? '').trim();
      let hint: string | undefined;
      let inner = false;
      for (let i = 1; i < bangParts.length; i++) {
        const part = bangParts[i]!.trim();
        if (part === 'inner') inner = true;
        else if (part && part !== 'left') hint = part;
      }

      nodes.push({
        kind: 'embed',
        alias: alias ?? relation,
        relation,
        hint,
        inner,
        children: parseSelectExpression(body),
      });
    } else if (token === '*') {
      nodes.push({ kind: 'wildcard', name: '*' });
    } else {
      const colonIdx = token.indexOf(':');
      if (colonIdx !== -1) {
        const alias = token.slice(0, colonIdx).trim();
        const col = token.slice(colonIdx + 1).trim();
        nodes.push({ kind: 'column', name: col, alias });
      } else {
        nodes.push({ kind: 'column', name: token });
      }
    }
  }
  return nodes;
}

function parsePgList(raw: string): string[] {
  const trimmed = raw.trim();
  const inner =
    (trimmed.startsWith('(') && trimmed.endsWith(')')) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}'))
      ? trimmed.slice(1, -1)
      : trimmed;
  if (!inner.trim()) return [];
  const items: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    if (ch === '"' && inner[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === ',' && !inQuotes) {
      items.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim() || inner.endsWith(',')) {
    items.push(cur.trim());
  }
  return items;
}

function castTypeSql(colMeta?: ColumnMeta): string {
  if (!colMeta) return 'text';
  if (colMeta.isArray) {
    return `${colMeta.udtName.slice(1)}[]`;
  }
  return colMeta.udtName;
}

function serializeValueForPg(val: unknown, colMeta?: ColumnMeta): unknown {
  if (val === undefined) return null;
  if (val === null) return null;
  if (colMeta && (colMeta.udtName === 'jsonb' || colMeta.udtName === 'json')) {
    return JSON.stringify(val);
  }
  return val;
}

function buildFilterCondition(
  col: string,
  expr: string,
  tableAlias: string,
  colMap: Map<string, ColumnMeta> | undefined,
  params: unknown[],
): string {
  let negated = false;
  let rest = expr;
  if (rest.startsWith('not.')) {
    negated = true;
    rest = rest.slice(4);
  }

  const dotIdx = rest.indexOf('.');
  if (dotIdx === -1) {
    throw new Error(`Unsupported filter expression: ${col}=${expr}`);
  }
  const op = rest.slice(0, dotIdx);
  const valRaw = rest.slice(dotIdx + 1);
  const colIdent = `${tableAlias}.${sanitizeIdent(col)}`;
  const colMeta = colMap?.get(col);
  const castSql = castTypeSql(colMeta);

  let sql: string;
  switch (op) {
    case 'eq': {
      params.push(valRaw);
      sql = `${colIdent} = $${params.length}::${castSql}`;
      break;
    }
    case 'neq': {
      params.push(valRaw);
      sql = `${colIdent} IS DISTINCT FROM $${params.length}::${castSql}`;
      break;
    }
    case 'gt': {
      params.push(valRaw);
      sql = `${colIdent} > $${params.length}::${castSql}`;
      break;
    }
    case 'gte': {
      params.push(valRaw);
      sql = `${colIdent} >= $${params.length}::${castSql}`;
      break;
    }
    case 'lt': {
      params.push(valRaw);
      sql = `${colIdent} < $${params.length}::${castSql}`;
      break;
    }
    case 'lte': {
      params.push(valRaw);
      sql = `${colIdent} <= $${params.length}::${castSql}`;
      break;
    }
    case 'like': {
      params.push(valRaw.replace(/\*/g, '%'));
      sql = `${colIdent}::text LIKE $${params.length}`;
      break;
    }
    case 'ilike': {
      params.push(valRaw.replace(/\*/g, '%'));
      sql = `${colIdent}::text ILIKE $${params.length}`;
      break;
    }
    case 'is': {
      const lower = valRaw.toLowerCase();
      if (lower === 'null') sql = `${colIdent} IS NULL`;
      else if (lower === 'true') sql = `${colIdent} IS TRUE`;
      else if (lower === 'false') sql = `${colIdent} IS FALSE`;
      else throw new Error(`Unsupported is. value: ${valRaw}`);
      break;
    }
    case 'in': {
      const items = parsePgList(valRaw);
      if (items.length === 0) {
        sql = 'FALSE';
      } else {
        params.push(items);
        sql = `${colIdent} = ANY($${params.length}::${castSql}[])`;
      }
      break;
    }
    case 'cs': {
      const items = parsePgList(valRaw);
      params.push(items);
      sql = `${colIdent} @> $${params.length}::${castSql}`;
      break;
    }
    case 'ov': {
      const items = parsePgList(valRaw);
      params.push(items);
      sql = `${colIdent} && $${params.length}::${castSql}`;
      break;
    }
    default:
      throw new Error(`Unsupported PostgREST filter operator: ${op}`);
  }

  return negated ? `NOT (${sql})` : sql;
}

function parseLogicalGroup(
  rawGroup: string,
  combinator: 'OR' | 'AND',
  tableAlias: string,
  colMap: Map<string, ColumnMeta> | undefined,
  params: unknown[],
): string {
  const trimmed = rawGroup.trim();
  const inner =
    trimmed.startsWith('(') && trimmed.endsWith(')')
      ? trimmed.slice(1, -1)
      : trimmed;
  const parts = splitTopLevelCommas(inner);
  const clauses: string[] = [];

  for (const part of parts) {
    if (part.startsWith('and(')) {
      clauses.push(
        parseLogicalGroup(part.slice(3), 'AND', tableAlias, colMap, params),
      );
    } else if (part.startsWith('or(')) {
      clauses.push(
        parseLogicalGroup(part.slice(2), 'OR', tableAlias, colMap, params),
      );
    } else {
      const dotIdx = part.indexOf('.');
      if (dotIdx === -1) continue;
      const col = part.slice(0, dotIdx);
      const expr = part.slice(dotIdx + 1);
      clauses.push(buildFilterCondition(col, expr, tableAlias, colMap, params));
    }
  }

  if (clauses.length === 0) return 'TRUE';
  return `(${clauses.join(` ${combinator} `)})`;
}

function buildWhereClause(
  searchParams: URLSearchParams,
  tableAlias: string,
  colMap: Map<string, ColumnMeta> | undefined,
  params: unknown[],
): string {
  const reserved = new Set([
    'select',
    'order',
    'limit',
    'offset',
    'on_conflict',
    'columns',
  ]);
  const clauses: string[] = [];

  for (const [key, value] of searchParams.entries()) {
    if (reserved.has(key)) continue;
    if (key === 'or') {
      clauses.push(parseLogicalGroup(value, 'OR', tableAlias, colMap, params));
    } else if (key === 'and') {
      clauses.push(parseLogicalGroup(value, 'AND', tableAlias, colMap, params));
    } else {
      clauses.push(buildFilterCondition(key, value, tableAlias, colMap, params));
    }
  }

  return clauses.length > 0 ? clauses.join(' AND ') : 'TRUE';
}

function resolveRelationFk(
  schema: SchemaCache,
  parentTable: string,
  targetRelation: string,
  hint?: string,
): { fk: ForeignKeyMeta; direction: 'many-to-one' | 'one-to-many' } | null {
  const candidates = schema.foreignKeys.filter(
    (fk) =>
      (fk.sourceTable === parentTable && fk.targetTable === targetRelation) ||
      (fk.targetTable === parentTable && fk.sourceTable === targetRelation),
  );
  if (candidates.length === 0) return null;

  let matched: ForeignKeyMeta | undefined;
  if (hint) {
    matched =
      candidates.find((fk) => fk.constraintName === hint) ??
      candidates.find((fk) => fk.sourceColumns.includes(hint)) ??
      candidates.find((fk) => fk.targetColumns.includes(hint));
  }
  if (!matched) {
    matched = candidates[0];
  }
  if (!matched) return null;

  return {
    fk: matched,
    direction: matched.sourceTable === parentTable ? 'many-to-one' : 'one-to-many',
  };
}

function buildSelectProjectionSql(
  schema: SchemaCache,
  tableName: string,
  tableAlias: string,
  ast: SelectAstNode[],
  depth = 0,
): { projectionSql: string; innerJoinConditions: string[] } {
  const colMap = schema.tables.get(tableName);
  const parts: string[] = [];
  const innerJoinConditions: string[] = [];
  const seenCols = new Set<string>();

  for (const node of ast) {
    if (node.kind === 'wildcard') {
      if (colMap) {
        for (const colName of colMap.keys()) {
          if (!seenCols.has(colName)) {
            seenCols.add(colName);
            parts.push(
              `${tableAlias}.${sanitizeIdent(colName)} AS ${sanitizeIdent(colName)}`,
            );
          }
        }
      } else {
        parts.push(`${tableAlias}.*`);
      }
    } else if (node.kind === 'column') {
      const outName = node.alias ?? node.name;
      seenCols.add(outName);
      parts.push(
        `${tableAlias}.${sanitizeIdent(node.name)} AS ${sanitizeIdent(outName)}`,
      );
    } else if (node.kind === 'embed') {
      const resolved = resolveRelationFk(
        schema,
        tableName,
        node.relation,
        node.hint,
      );
      if (!resolved) {
        throw new Error(
          `Could not resolve foreign-key relationship from ${tableName} to ${node.relation}${
            node.hint ? ` (hint: ${node.hint})` : ''
          }`,
        );
      }

      const childAlias = `emb_${depth}_${parts.length}`;
      const childProj = buildSelectProjectionSql(
        schema,
        node.relation,
        childAlias,
        node.children,
        depth + 1,
      );
      const joinPredicates: string[] = [];
      for (let i = 0; i < resolved.fk.sourceColumns.length; i++) {
        const sCol = resolved.fk.sourceColumns[i]!;
        const tCol = resolved.fk.targetColumns[i]!;
        if (resolved.direction === 'many-to-one') {
          joinPredicates.push(
            `${childAlias}.${sanitizeIdent(tCol)} = ${tableAlias}.${sanitizeIdent(sCol)}`,
          );
        } else {
          joinPredicates.push(
            `${childAlias}.${sanitizeIdent(sCol)} = ${tableAlias}.${sanitizeIdent(tCol)}`,
          );
        }
      }
      const allConds = [...joinPredicates, ...childProj.innerJoinConditions];
      const relTableSql = `public.${sanitizeIdent(node.relation)} ${childAlias}`;
      const whereSql = allConds.join(' AND ');

      if (resolved.direction === 'many-to-one') {
        const subq = `(SELECT row_to_json(sub_row) FROM (SELECT ${childProj.projectionSql} FROM ${relTableSql} WHERE ${whereSql} LIMIT 1) sub_row)`;
        parts.push(`${subq} AS ${sanitizeIdent(node.alias)}`);
        if (node.inner) {
          innerJoinConditions.push(
            `EXISTS (SELECT 1 FROM ${relTableSql} WHERE ${whereSql})`,
          );
        }
      } else {
        const subq = `(SELECT COALESCE(json_agg(row_to_json(sub_row)), '[]'::json) FROM (SELECT ${childProj.projectionSql} FROM ${relTableSql} WHERE ${whereSql}) sub_row)`;
        parts.push(`${subq} AS ${sanitizeIdent(node.alias)}`);
        if (node.inner) {
          innerJoinConditions.push(
            `EXISTS (SELECT 1 FROM ${relTableSql} WHERE ${whereSql})`,
          );
        }
      }
    }
  }

  return {
    projectionSql: parts.length > 0 ? parts.join(', ') : `${tableAlias}.*`,
    innerJoinConditions,
  };
}

function parseOrderClause(orderRaw: string | null, tableAlias: string): string {
  if (!orderRaw) return '';
  const items = splitTopLevelCommas(orderRaw);
  const sqlParts: string[] = [];
  for (const item of items) {
    const segs = item.split('.');
    const col = segs[0];
    if (!col) continue;
    let dir = 'ASC';
    let nulls = '';
    for (let i = 1; i < segs.length; i++) {
      const s = segs[i]?.toLowerCase();
      if (s === 'desc') dir = 'DESC';
      else if (s === 'asc') dir = 'ASC';
      else if (s === 'nullsfirst') nulls = ' NULLS FIRST';
      else if (s === 'nullslast') nulls = ' NULLS LAST';
    }
    sqlParts.push(`${tableAlias}.${sanitizeIdent(col)} ${dir}${nulls}`);
  }
  return sqlParts.length > 0 ? `ORDER BY ${sqlParts.join(', ')}` : '';
}

function matchesFilterString(
  row: Record<string, unknown>,
  filterStr?: string,
): boolean {
  if (!filterStr) return true;
  const parts = splitTopLevelCommas(filterStr);
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const col = part.slice(0, eqIdx).trim();
    const expr = part.slice(eqIdx + 1).trim();
    const dotIdx = expr.indexOf('.');
    if (dotIdx === -1) continue;
    const op = expr.slice(0, dotIdx);
    const expected = expr.slice(dotIdx + 1);
    const actual = row[col];

    if (op === 'eq' && String(actual ?? '') !== expected) return false;
    if (op === 'neq' && String(actual ?? '') === expected) return false;
    if (op === 'in') {
      const list = parsePgList(expected);
      if (!list.includes(String(actual ?? ''))) return false;
    }
  }
  return true;
}

export async function startLocalSupabaseServer(
  options: LocalSupabaseOptions = {},
): Promise<LocalSupabaseHandle> {
  const port = options.port ?? DEFAULT_E2E_SUPABASE_PORT;
  const jwtSecret = options.jwtSecret ?? DEFAULT_E2E_JWT_SECRET;
  const { anonKey, serviceRoleKey } = createGatewayKeys(jwtSecret);
  const runtime = detectContainerRuntime(options.runtime);
  const pgPort = options.pgPort ?? (await getFreePort());
  const containerName = `seekrs-e2e-pg-${Date.now()}-${process.pid}`;
  const pgConnectionString = `postgresql://${DB_USER}:${DB_PASS}@127.0.0.1:${pgPort}/${DB_NAME}`;
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seekrs-e2e-storage-'));
  const log = (...args: unknown[]) => {
    if (!options.silent) {
      console.log('[e2e-gateway]', ...args);
    }
  };

  log(`Starting ${runtime} container ${containerName} (${PG_IMAGE}) on 127.0.0.1:${pgPort}`);
  const containerId = execFileSync(
    runtime,
    [
      'run',
      '-d',
      '--rm',
      '--name',
      containerName,
      '-e',
      `POSTGRES_PASSWORD=${DB_PASS}`,
      '-e',
      `POSTGRES_DB=${DB_NAME}`,
      '-p',
      `127.0.0.1:${pgPort}:5432`,
      PG_IMAGE,
    ],
    { encoding: 'utf8' },
  ).trim();

  let pool: Pool | null = null;
  let listenerClient: Client | null = null;
  let httpServer: http.Server | null = null;
  let wss: WebSocketServer | null = null;
  let stopped = false;

  const cleanupOnError = async () => {
    try {
      if (wss) wss.close();
      if (httpServer) httpServer.close();
      if (listenerClient) await listenerClient.end();
      if (pool) await pool.end();
    } catch {
      // ignore
    }
    try {
      execFileSync(runtime, ['stop', '-t', '2', containerId], { stdio: 'ignore' });
    } catch {
      // ignore
    }
    try {
      fs.rmSync(storageDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  };

  try {
    await waitForPostgres(pgConnectionString);
    pool = new Pool({ connectionString: pgConnectionString, max: 16 });

    const applyMigrationsAndHelpers = async () => {
      const p = pool!;
      const shimPath = path.resolve(
        process.cwd(),
        'tests/rls/00_supabase_shim.sql',
      );
      await p.query(fs.readFileSync(shimPath, 'utf8'));

      const migrationsDir = path.resolve(process.cwd(), 'supabase/migrations');
      const migrationFiles = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();
      for (const file of migrationFiles) {
        await p.query(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
      }

      // Grant service_role full access across public, auth, and storage schemas
      await p.query(`
        GRANT USAGE ON SCHEMA public, auth, storage TO service_role;
        GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
        GRANT ALL ON ALL TABLES IN SCHEMA auth TO service_role;
        GRANT ALL ON ALL TABLES IN SCHEMA storage TO service_role;
        GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
        GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;
        GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO service_role;
        GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA storage TO service_role;
      `);

      // Install test-only PG NOTIFY trigger for Realtime postgres_changes
      await p.query(`
        CREATE OR REPLACE FUNCTION public._e2e_notify_realtime()
        RETURNS trigger
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = public
        AS $$
        DECLARE
          v_new jsonb;
          v_old jsonb;
          v_row_id text;
          v_payload text;
        BEGIN
          IF TG_OP = 'INSERT' THEN
            v_new := to_jsonb(NEW);
            v_old := '{}'::jsonb;
            v_row_id := COALESCE(v_new->>'id', '');
          ELSIF TG_OP = 'UPDATE' THEN
            v_new := to_jsonb(NEW);
            v_old := to_jsonb(OLD);
            v_row_id := COALESCE(v_new->>'id', '');
          ELSE
            v_new := '{}'::jsonb;
            v_old := to_jsonb(OLD);
            v_row_id := COALESCE(v_old->>'id', '');
          END IF;

          v_payload := json_build_object(
            'schema', TG_TABLE_SCHEMA,
            'table', TG_TABLE_NAME,
            'type', TG_OP,
            'id', v_row_id,
            'commit_timestamp', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'record', CASE WHEN octet_length(v_new::text) < 5500 THEN v_new ELSE NULL END,
            'old_record', CASE WHEN octet_length(v_old::text) < 1500 THEN v_old ELSE NULL END
          )::text;

          PERFORM pg_notify('seekrs_realtime', v_payload);
          RETURN NULL;
        END;
        $$;
      `);

      for (const tbl of REALTIME_TABLES) {
        await p.query(`
          DROP TRIGGER IF EXISTS trg_e2e_realtime_${tbl} ON public.${sanitizeIdent(tbl)};
          CREATE TRIGGER trg_e2e_realtime_${tbl}
            AFTER INSERT OR UPDATE OR DELETE ON public.${sanitizeIdent(tbl)}
            FOR EACH ROW EXECUTE FUNCTION public._e2e_notify_realtime();
        `);
      }

      // Seed the 3 E2E test personas
      for (const persona of Object.values(E2E_PERSONAS)) {
        const meta = {
          full_name: persona.displayName,
          name: persona.displayName,
          avatar_url: `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(persona.displayName)}`,
        };
        await p.query(
          `
          INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at)
          VALUES ($1::uuid, $2, $3::jsonb, '{"provider":"github","providers":["github"]}'::jsonb, now())
          ON CONFLICT (id) DO NOTHING
          `,
          [persona.id, persona.email, JSON.stringify(meta)],
        );
        await p.query(
          `
          UPDATE public.profiles
          SET display_name = $2, timezone = $3
          WHERE id = $1::uuid
          `,
          [persona.id, persona.displayName, persona.timezone],
        );
      }
    };

    const seedMockData = async () => {
      const seedPath = path.resolve(process.cwd(), 'supabase/seed.sql');
      if (fs.existsSync(seedPath)) {
        await pool!.query(fs.readFileSync(seedPath, 'utf8'));
      }
      // Copy sample PDF bytes to temp storage dir for Alex Chen's seeded resume
      const samplePdf = path.resolve(
        process.cwd(),
        'tests/fixtures/sample-resume.pdf',
      );
      if (fs.existsSync(samplePdf)) {
        const seededObjPath = path.join(
          storageDir,
          'resumes',
          '22222222-2222-4222-8222-222222222201',
          '11111111-1111-4111-8111-111111111101',
          'alex-chen-resume.pdf',
        );
        fs.mkdirSync(path.dirname(seededObjPath), { recursive: true });
        fs.copyFileSync(samplePdf, seededObjPath);
      }
    };

    await applyMigrationsAndHelpers();
    if (options.applySeedSql) {
      await seedMockData();
    }

    let schemaCache = await introspectSchema(pool);

    // In-memory Auth stores
    const authCodes = new Map<
      string,
      {
        userId: string;
        codeChallenge?: string;
        codeChallengeMethod?: string;
        expiresAt: number;
      }
    >();
    const refreshTokens = new Map<string, string>(); // token -> userId
    const otpTokens = new Map<
      string,
      { email: string; redirectTo: string; createdAt: number }
    >();
    const lastOtpByEmail = new Map<string, string>();

    const fetchSupabaseUser = async (
      userId: string,
    ): Promise<SupabaseUserJson | null> => {
      const res = await pool!.query<{
        id: string;
        aud: string;
        role: string;
        email: string;
        email_confirmed_at: Date | null;
        raw_app_meta_data: Record<string, unknown>;
        raw_user_meta_data: Record<string, unknown>;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at FROM auth.users WHERE id = $1::uuid`,
        [userId],
      );
      const row = res.rows[0];
      if (!row) return null;
      const confirmed = row.email_confirmed_at
        ? row.email_confirmed_at.toISOString()
        : null;
      return {
        id: row.id,
        aud: row.aud ?? 'authenticated',
        role: row.role ?? 'authenticated',
        email: row.email,
        email_confirmed_at: confirmed,
        confirmed_at: confirmed,
        phone: '',
        app_metadata: row.raw_app_meta_data ?? {
          provider: 'github',
          providers: ['github'],
        },
        user_metadata: row.raw_user_meta_data ?? {},
        identities: [
          {
            id: row.id,
            user_id: row.id,
            identity_data: { email: row.email, sub: row.id },
            provider: 'github',
          },
        ],
        created_at: row.created_at.toISOString(),
        updated_at: row.updated_at.toISOString(),
        is_anonymous: false,
      };
    };

    const createSessionForUser = async (
      userId: string,
    ): Promise<SessionPayload> => {
      const user = await fetchSupabaseUser(userId);
      if (!user) {
        throw new Error(`Auth user not found: ${userId}`);
      }
      const nowSec = Math.floor(Date.now() / 1000);
      const expiresIn = 3600;
      const expiresAt = nowSec + expiresIn;
      const accessToken = signHs256Jwt(
        {
          aud: 'authenticated',
          exp: expiresAt,
          iat: nowSec,
          sub: user.id,
          email: user.email,
          role: 'authenticated',
          app_metadata: user.app_metadata,
          user_metadata: user.user_metadata,
        },
        jwtSecret,
      );
      const refreshToken = `rt_${crypto.randomBytes(24).toString('hex')}`;
      refreshTokens.set(refreshToken, user.id);
      return {
        access_token: accessToken,
        token_type: 'bearer',
        expires_in: expiresIn,
        expires_at: expiresAt,
        refresh_token: refreshToken,
        user,
      };
    };

    const extractAuthContext = (
      req: IncomingMessage,
    ): {
      role: 'anon' | 'authenticated' | 'service_role';
      userId: string | null;
      claims: Record<string, unknown>;
    } => {
      const authHeader = req.headers.authorization;
      const bearer = authHeader?.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : null;
      const apiKey =
        typeof req.headers.apikey === 'string' ? req.headers.apikey.trim() : null;
      const token = bearer ?? apiKey;
      if (!token) {
        return { role: 'anon', userId: null, claims: {} };
      }
      const claims = verifyHs256Jwt(token, jwtSecret);
      if (!claims) {
        return { role: 'anon', userId: null, claims: {} };
      }
      if (claims.role === 'service_role') {
        return { role: 'service_role', userId: null, claims };
      }
      if (typeof claims.sub === 'string' && claims.sub) {
        return { role: 'authenticated', userId: claims.sub, claims };
      }
      return { role: 'anon', userId: null, claims };
    };

    const withRlsTx = async <T>(
      authCtx: {
        role: 'anon' | 'authenticated' | 'service_role';
        userId: string | null;
        claims: Record<string, unknown>;
      },
      fn: (client: PoolClient) => Promise<T>,
    ): Promise<T> => {
      const client = await pool!.connect();
      try {
        await client.query('BEGIN');
        if (authCtx.role === 'service_role') {
          await client.query('SET LOCAL ROLE service_role');
        } else if (authCtx.role === 'authenticated' && authCtx.userId) {
          await client.query('SET LOCAL ROLE authenticated');
          await client.query(
            `SELECT
              set_config('request.jwt.claims', $1, true),
              set_config('request.jwt.claim.sub', $2, true),
              set_config('request.jwt.claim.role', 'authenticated', true)`,
            [JSON.stringify(authCtx.claims), authCtx.userId],
          );
        } else {
          await client.query('SET LOCAL ROLE anon');
          await client.query(
            `SELECT
              set_config('request.jwt.claims', '{}', true),
              set_config('request.jwt.claim.sub', '', true),
              set_config('request.jwt.claim.role', 'anon', true)`,
          );
        }
        const out = await fn(client);
        await client.query('COMMIT');
        return out;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore
        }
        throw err;
      } finally {
        client.release();
      }
    };

    // Realtime state
    const wsClients = new Map<string, WsClientState>();
    const presenceState = new Map<string, Map<string, PresenceEntry[]>>(); // topic -> key -> entries
    let pgSubCounter = 0;

    const sendWsFrame = (
      ws: WebSocket,
      joinRef: string | null,
      ref: string | null,
      topic: string,
      event: string,
      payload: unknown,
    ) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify([joinRef, ref, topic, event, payload]));
      }
    };

    const serializePresenceTopic = (topic: string) => {
      const topicMap = presenceState.get(topic);
      const out: Record<
        string,
        { metas: Array<Record<string, unknown> & { phx_ref: string }> }
      > = {};
      if (!topicMap) return out;
      for (const [key, entries] of topicMap.entries()) {
        if (entries.length === 0) continue;
        out[key] = {
          metas: entries.map((e) => ({
            ...e.payload,
            phx_ref: e.phx_ref,
          })),
        };
      }
      return out;
    };

    const broadcastPresenceDiff = (
      topic: string,
      joins: Record<string, { metas: Array<Record<string, unknown>> }>,
      leaves: Record<string, { metas: Array<Record<string, unknown>> }>,
    ) => {
      for (const client of wsClients.values()) {
        const ch = client.channels.get(topic);
        if (ch && ch.presenceEnabled) {
          sendWsFrame(client.ws, null, null, topic, 'presence_diff', {
            joins,
            leaves,
          });
        }
      }
    };

    // Listen to PostgreSQL NOTIFY for real-time postgres_changes
    listenerClient = new Client({ connectionString: pgConnectionString });
    await listenerClient.connect();
    await listenerClient.query('LISTEN seekrs_realtime');
    listenerClient.on('notification', async (msg) => {
      if (msg.channel !== 'seekrs_realtime' || !msg.payload) return;
      try {
        const evt = JSON.parse(msg.payload) as {
          schema: string;
          table: string;
          type: 'INSERT' | 'UPDATE' | 'DELETE';
          id: string;
          commit_timestamp: string;
          record: Record<string, unknown> | null;
          old_record: Record<string, unknown> | null;
        };

        let record = evt.record;
        if (evt.type !== 'DELETE' && record === null && evt.id) {
          const fetched = await pool!.query(
            `SELECT to_jsonb(t) AS row_data FROM public.${sanitizeIdent(evt.table)} t WHERE id = $1::uuid`,
            [evt.id],
          );
          record =
            (fetched.rows[0]?.row_data as Record<string, unknown> | undefined) ??
            {};
        }

        const targetRow = evt.type === 'DELETE' ? (evt.old_record ?? {}) : (record ?? {});

        for (const client of wsClients.values()) {
          for (const ch of client.channels.values()) {
            const matchingIds: string[] = [];
            for (const sub of ch.postgresChanges) {
              if (sub.schema !== '*' && sub.schema !== evt.schema) continue;
              if (sub.table && sub.table !== evt.table) continue;
              if (sub.event !== '*' && sub.event !== evt.type) continue;
              if (!matchesFilterString(targetRow, sub.filter)) continue;
              matchingIds.push(sub.id);
            }
            if (matchingIds.length > 0) {
              sendWsFrame(client.ws, null, null, ch.topic, 'postgres_changes', {
                ids: matchingIds,
                data: {
                  schema: evt.schema,
                  table: evt.table,
                  commit_timestamp: evt.commit_timestamp,
                  type: evt.type,
                  errors: [],
                  columns: [],
                  record: evt.type === 'DELETE' ? null : (record ?? {}),
                  old_record: evt.type === 'INSERT' ? null : (evt.old_record ?? {}),
                },
              });
            }
          }
        }
      } catch (err) {
        log('Realtime notify dispatch error:', err);
      }
    });

    const handleAuthRequest = async (
      req: IncomingMessage,
      res: ServerResponse,
      url: URL,
    ) => {
      const subPath = url.pathname.replace(/^\/auth\/v1/, '') || '/';
      const method = req.method ?? 'GET';

      if (subPath === '/settings' && method === 'GET') {
        return sendJson(res, 200, {
          external: { email: true, github: true, google: true },
          disable_signup: false,
          mailer_autoconfirm: true,
        });
      }

      if (subPath === '/authorize' && method === 'GET') {
        const provider = url.searchParams.get('provider') ?? 'github';
        const redirectTo =
          url.searchParams.get('redirect_to') ?? 'http://127.0.0.1:3100/auth/callback';
        const codeChallenge = url.searchParams.get('code_challenge') ?? undefined;
        const codeChallengeMethod =
          url.searchParams.get('code_challenge_method') ?? undefined;
        const personaParam = url.searchParams.get('persona') as
          | keyof typeof E2E_PERSONAS
          | null;
        const auto = url.searchParams.get('auto');

        const issueRedirect = (personaKey: keyof typeof E2E_PERSONAS) => {
          const persona = E2E_PERSONAS[personaKey] ?? E2E_PERSONAS.userA;
          const code = `e2e_code_${crypto.randomBytes(16).toString('hex')}`;
          authCodes.set(code, {
            userId: persona.id,
            codeChallenge,
            codeChallengeMethod,
            expiresAt: Date.now() + 5 * 60 * 1000,
          });
          const target = new URL(redirectTo);
          target.searchParams.set('code', code);
          res.writeHead(302, { Location: target.toString() });
          res.end();
        };

        if (personaParam && personaParam in E2E_PERSONAS) {
          return issueRedirect(personaParam);
        }
        if (auto === '1') {
          return issueRedirect('userA');
        }

        const confirmUrl = (key: keyof typeof E2E_PERSONAS) => {
          const u = new URL(
            `${url.origin}/auth/v1/authorize/confirm`,
          );
          u.searchParams.set('persona', key);
          u.searchParams.set('redirect_to', redirectTo);
          if (codeChallenge) u.searchParams.set('code_challenge', codeChallenge);
          if (codeChallengeMethod)
            u.searchParams.set('code_challenge_method', codeChallengeMethod);
          return u.toString();
        };

        const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Local E2E Auth (${escapeHtml(provider)})</title></head>
<body style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:32px;">
  <h1>Seekrs Local Auth (${escapeHtml(provider)})</h1>
  <p>Select a deterministic test persona to complete OAuth PKCE callback:</p>
  <div style="display:flex;flex-direction:column;gap:12px;max-width:360px;">
    <a data-testid="e2e-login-userA" href="${escapeHtml(confirmUrl('userA'))}" style="padding:12px 16px;background:#6366f1;color:#fff;text-decoration:none;border-radius:8px;">Continue as User A Owner (owner@e2e.seekrs.app)</a>
    <a data-testid="e2e-login-userB" href="${escapeHtml(confirmUrl('userB'))}" style="padding:12px 16px;background:#181a20;color:#f4f4f5;border:1px solid #23262f;text-decoration:none;border-radius:8px;">Continue as User B Peer (peer@e2e.seekrs.app)</a>
    <a data-testid="e2e-login-userC" href="${escapeHtml(confirmUrl('userC'))}" style="padding:12px 16px;background:#181a20;color:#f4f4f5;border:1px solid #23262f;text-decoration:none;border-radius:8px;">Continue as User C Outsider (outsider@e2e.seekrs.app)</a>
  </div>
</body>
</html>`;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      if (subPath === '/authorize/confirm' && method === 'GET') {
        const personaKey = (url.searchParams.get('persona') ?? 'userA') as keyof typeof E2E_PERSONAS;
        const persona = E2E_PERSONAS[personaKey] ?? E2E_PERSONAS.userA;
        const redirectTo =
          url.searchParams.get('redirect_to') ?? 'http://127.0.0.1:3100/auth/callback';
        const codeChallenge = url.searchParams.get('code_challenge') ?? undefined;
        const codeChallengeMethod =
          url.searchParams.get('code_challenge_method') ?? undefined;

        const code = `e2e_code_${crypto.randomBytes(16).toString('hex')}`;
        authCodes.set(code, {
          userId: persona.id,
          codeChallenge,
          codeChallengeMethod,
          expiresAt: Date.now() + 5 * 60 * 1000,
        });
        const target = new URL(redirectTo);
        target.searchParams.set('code', code);
        res.writeHead(302, { Location: target.toString() });
        res.end();
        return;
      }

      if (subPath === '/token' && method === 'POST') {
        const grantType = url.searchParams.get('grant_type') ?? '';
        const body = (await readJsonBody(req)) as Record<string, unknown> | null;

        if (grantType === 'pkce') {
          const authCode = typeof body?.auth_code === 'string' ? body.auth_code : '';
          const codeVerifier =
            typeof body?.code_verifier === 'string' ? body.code_verifier : '';
          const entry = authCodes.get(authCode);
          if (!entry || entry.expiresAt < Date.now()) {
            return sendJson(res, 400, {
              error: 'invalid_grant',
              error_description: 'Invalid or expired PKCE auth code',
            });
          }
          if (entry.codeChallenge && entry.codeChallengeMethod?.toLowerCase() === 's256') {
            const computed = base64UrlEncode(
              crypto.createHash('sha256').update(codeVerifier).digest(),
            );
            if (computed !== entry.codeChallenge) {
              return sendJson(res, 400, {
                error: 'invalid_grant',
                error_description: 'PKCE code_verifier mismatch',
              });
            }
          }
          authCodes.delete(authCode);
          const session = await createSessionForUser(entry.userId);
          return sendJson(res, 200, session);
        }

        if (grantType === 'password') {
          const email =
            typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
          if (!email) {
            return sendJson(res, 400, {
              error: 'invalid_request',
              error_description: 'Email is required',
            });
          }
          const userRes = await pool!.query<{ id: string }>(
            `SELECT id FROM auth.users WHERE lower(email) = $1`,
            [email],
          );
          const row = userRes.rows[0];
          if (!row) {
            return sendJson(res, 400, {
              error: 'invalid_grant',
              error_description: 'Invalid login credentials',
            });
          }
          const session = await createSessionForUser(row.id);
          return sendJson(res, 200, session);
        }

        if (grantType === 'refresh_token') {
          const rt =
            typeof body?.refresh_token === 'string' ? body.refresh_token : '';
          const userId = refreshTokens.get(rt);
          if (!userId) {
            return sendJson(res, 400, {
              error: 'invalid_grant',
              error_description: 'Invalid refresh token',
            });
          }
          refreshTokens.delete(rt);
          const session = await createSessionForUser(userId);
          return sendJson(res, 200, session);
        }

        return sendJson(res, 400, {
          error: 'unsupported_grant_type',
          error_description: `Unsupported grant_type: ${grantType}`,
        });
      }

      if (subPath === '/otp' && method === 'POST') {
        const body = (await readJsonBody(req)) as Record<string, unknown> | null;
        const email =
          typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
        const optionsObj =
          body?.options && typeof body.options === 'object'
            ? (body.options as Record<string, unknown>)
            : {};
        const redirectTo =
          typeof body?.redirect_to === 'string'
            ? body.redirect_to
            : typeof optionsObj.emailRedirectTo === 'string'
              ? optionsObj.emailRedirectTo
              : 'http://127.0.0.1:3100/auth/callback';

        if (!email) {
          return sendJson(res, 400, { error: 'validation_failed', msg: 'Email required' });
        }
        await pool!.query(
          `INSERT INTO auth.users (email, raw_user_meta_data, email_confirmed_at)
           VALUES ($1, jsonb_build_object('full_name', split_part($1, '@', 1)), now())
           ON CONFLICT (email) DO NOTHING`,
          [email],
        );
        const token = crypto.randomBytes(16).toString('hex');
        otpTokens.set(token, { email, redirectTo, createdAt: Date.now() });
        const verifyUrl = `${url.origin}/auth/v1/verify?token=${token}&type=magiclink&redirect_to=${encodeURIComponent(redirectTo)}`;
        lastOtpByEmail.set(email, verifyUrl);
        return sendJson(res, 200, {});
      }

      if (subPath === '/test/last-otp' && method === 'GET') {
        const email = (url.searchParams.get('email') ?? '').trim().toLowerCase();
        return sendJson(res, 200, {
          verifyUrl: lastOtpByEmail.get(email) ?? null,
        });
      }

      if (subPath === '/verify' && method === 'GET') {
        const token = url.searchParams.get('token') ?? '';
        const otp = otpTokens.get(token);
        if (!otp) {
          return sendJson(res, 400, { error: 'invalid_token', msg: 'OTP expired or invalid' });
        }
        otpTokens.delete(token);
        const userRes = await pool!.query<{ id: string }>(
          `SELECT id FROM auth.users WHERE lower(email) = $1`,
          [otp.email],
        );
        const userId = userRes.rows[0]?.id;
        if (!userId) {
          return sendJson(res, 404, { error: 'user_not_found' });
        }
        const code = `e2e_code_${crypto.randomBytes(16).toString('hex')}`;
        authCodes.set(code, {
          userId,
          expiresAt: Date.now() + 5 * 60 * 1000,
        });
        const redirectTo = url.searchParams.get('redirect_to') ?? otp.redirectTo;
        const target = new URL(redirectTo);
        target.searchParams.set('code', code);
        res.writeHead(302, { Location: target.toString() });
        res.end();
        return;
      }

      if (subPath === '/user') {
        const authCtx = extractAuthContext(req);
        if (authCtx.role !== 'authenticated' || !authCtx.userId) {
          return sendJson(res, 401, {
            code: 401,
            error_code: 'bad_jwt',
            msg: 'Invalid or missing JWT',
          });
        }
        if (method === 'GET') {
          const user = await fetchSupabaseUser(authCtx.userId);
          if (!user) {
            return sendJson(res, 404, { code: 404, msg: 'User not found' });
          }
          return sendJson(res, 200, user);
        }
        if (method === 'PUT') {
          const body = (await readJsonBody(req)) as Record<string, unknown> | null;
          if (body?.data && typeof body.data === 'object') {
            await pool!.query(
              `UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data || $2::jsonb, updated_at = now() WHERE id = $1::uuid`,
              [authCtx.userId, JSON.stringify(body.data)],
            );
          }
          if (typeof body?.email === 'string' && body.email) {
            await pool!.query(
              `UPDATE auth.users SET email = $2, updated_at = now() WHERE id = $1::uuid`,
              [authCtx.userId, body.email],
            );
          }
          const user = await fetchSupabaseUser(authCtx.userId);
          return sendJson(res, 200, user);
        }
      }

      if (subPath === '/logout' && method === 'POST') {
        return sendEmpty(res, 204);
      }

      return sendJson(res, 404, {
        error: 'not_found',
        message: `Unhandled Auth endpoint: ${method} ${subPath}`,
      });
    };

    const handleRestRequest = async (
      req: IncomingMessage,
      res: ServerResponse,
      url: URL,
    ) => {
      const subPath = url.pathname.replace(/^\/rest\/v1/, '');
      const method = req.method ?? 'GET';
      const authCtx = extractAuthContext(req);
      const acceptHeader = req.headers.accept ?? '';
      const wantsSingle = acceptHeader.includes('application/vnd.pgrst.object+json');
      const preferHeader = req.headers.prefer ?? '';
      const wantsCountExact = preferHeader.includes('count=exact');
      const wantsRepresentation =
        preferHeader.includes('return=representation') ||
        url.searchParams.has('select');

      // RPC Execution
      if (subPath.startsWith('/rpc/')) {
        const fnName = subPath.slice('/rpc/'.length).replace(/\/+$/, '');
        const rpcMeta = schemaCache.rpcs.get(fnName);
        if (!rpcMeta) {
          return sendJson(res, 404, {
            code: 'PGRST202',
            message: `Could not find the function public.${fnName} in the schema cache`,
          });
        }

        let rawArgs: Record<string, unknown> = {};
        if (method === 'GET') {
          for (const [k, v] of url.searchParams.entries()) {
            rawArgs[k] = v;
          }
        } else {
          const body = (await readJsonBody(req)) as Record<string, unknown> | null;
          rawArgs = body ?? {};
        }

        const boundValues: unknown[] = [];
        const namedArgExprs: string[] = [];
        for (const arg of rpcMeta.args) {
          if (Object.prototype.hasOwnProperty.call(rawArgs, arg.name)) {
            const rawVal = rawArgs[arg.name];
            const serialized =
              arg.typeSql === 'jsonb' || arg.typeSql === 'json'
                ? JSON.stringify(rawVal)
                : rawVal;
            boundValues.push(serialized);
            namedArgExprs.push(
              `${sanitizeIdent(arg.name)} := $${boundValues.length}::${arg.typeSql}`,
            );
          } else if (!arg.hasDefault) {
            return sendJson(res, 400, {
              code: 'PGRST202',
              message: `Missing required RPC argument: ${arg.name}`,
            });
          }
        }

        try {
          const rows = await withRlsTx(authCtx, async (client) => {
            const callSql = `SELECT * FROM public.${sanitizeIdent(fnName)}(${namedArgExprs.join(', ')})`;
            const result = await client.query(callSql, boundValues);
            return result.rows as Array<Record<string, unknown>>;
          });

          if (!rpcMeta.returnsSet) {
            // Single composite/scalar return
            const first = rows[0] ?? null;
            if (wantsSingle) {
              return sendJson(res, 200, first);
            }
            return sendJson(res, 200, first);
          }

          if (wantsSingle) {
            if (rows.length !== 1) {
              return sendJson(res, 406, {
                code: 'PGRST116',
                details: `The result contains ${rows.length} rows`,
                hint: null,
                message: 'Cannot coerce the result to a single JSON object',
              });
            }
            return sendJson(res, 200, rows[0]);
          }

          const headers: Record<string, string> = {};
          if (wantsCountExact) {
            headers['Content-Range'] =
              rows.length > 0 ? `0-${rows.length - 1}/${rows.length}` : `*/0`;
          }
          return sendJson(res, 200, rows, headers);
        } catch (err) {
          const mapped = parsePgErrorCode(err);
          return sendJson(res, mapped.status, {
            code: mapped.code,
            message: mapped.message,
            details: mapped.details,
            hint: mapped.hint,
          });
        }
      }

      // Table CRUD
      const tableName = subPath.replace(/^\/+/, '').split('/')[0] ?? '';
      if (!tableName || !schemaCache.tables.has(tableName)) {
        return sendJson(res, 404, {
          code: 'PGRST205',
          message: `Could not find the table 'public.${tableName}' in the schema cache`,
        });
      }

      const colMap = schemaCache.tables.get(tableName)!;

      if (method === 'GET' || method === 'HEAD') {
        try {
          const selectRaw = url.searchParams.get('select') ?? '*';
          const ast = parseSelectExpression(selectRaw);
          const proj = buildSelectProjectionSql(schemaCache, tableName, 't', ast);
          const params: unknown[] = [];
          const whereBase = buildWhereClause(url.searchParams, 't', colMap, params);
          const allConds = [whereBase, ...proj.innerJoinConditions].filter(Boolean);
          const whereSql = allConds.join(' AND ');
          const orderSql = parseOrderClause(url.searchParams.get('order'), 't');

          let limitNum: number | null = null;
          let offsetNum = 0;
          const limitParam = url.searchParams.get('limit');
          if (limitParam !== null && /^\d+$/.test(limitParam)) {
            limitNum = Number.parseInt(limitParam, 10);
          }
          const offsetParam = url.searchParams.get('offset');
          if (offsetParam !== null && /^\d+$/.test(offsetParam)) {
            offsetNum = Number.parseInt(offsetParam, 10);
          }
          const rangeHeader = req.headers.range;
          if (rangeHeader) {
            const m = /^(\d+)-(\d+)$/.exec(rangeHeader);
            if (m && m[1] && m[2]) {
              const start = Number.parseInt(m[1], 10);
              const end = Number.parseInt(m[2], 10);
              offsetNum = start;
              limitNum = Math.max(0, end - start + 1);
            }
          }

          let limitSql = '';
          if (limitNum !== null) {
            params.push(limitNum);
            limitSql += ` LIMIT $${params.length}`;
          }
          if (offsetNum > 0) {
            params.push(offsetNum);
            limitSql += ` OFFSET $${params.length}`;
          }

          const { rows, totalCount } = await withRlsTx(authCtx, async (client) => {
            let total = 0;
            if (wantsCountExact || method === 'HEAD') {
              const countParams = params.slice(
                0,
                params.length - (limitNum !== null ? 1 : 0) - (offsetNum > 0 ? 1 : 0),
              );
              const cntRes = await client.query<{ cnt: string }>(
                `SELECT COUNT(*)::text AS cnt FROM public.${sanitizeIdent(tableName)} t WHERE ${whereSql}`,
                countParams,
              );
              total = Number.parseInt(cntRes.rows[0]?.cnt ?? '0', 10);
            }

            if (method === 'HEAD') {
              return { rows: [], totalCount: total };
            }

            const sql = `SELECT ${proj.projectionSql} FROM public.${sanitizeIdent(tableName)} t WHERE ${whereSql} ${orderSql}${limitSql}`;
            const dataRes = await client.query(sql, params);
            if (!wantsCountExact) total = dataRes.rows.length;
            return {
              rows: dataRes.rows as Array<Record<string, unknown>>,
              totalCount: total,
            };
          });

          const headers: Record<string, string> = {};
          if (wantsCountExact || method === 'HEAD') {
            headers['Content-Range'] =
              rows.length > 0
                ? `${offsetNum}-${offsetNum + rows.length - 1}/${totalCount}`
                : `*/${totalCount}`;
          }

          if (method === 'HEAD') {
            return sendEmpty(res, 200, headers);
          }

          if (wantsSingle) {
            if (rows.length !== 1) {
              return sendJson(res, 406, {
                code: 'PGRST116',
                details: `The result contains ${rows.length} rows`,
                hint: null,
                message: 'Cannot coerce the result to a single JSON object',
              });
            }
            return sendJson(res, 200, rows[0], headers);
          }

          return sendJson(res, 200, rows, headers);
        } catch (err) {
          const mapped = parsePgErrorCode(err);
          return sendJson(res, mapped.status, {
            code: mapped.code,
            message: mapped.message,
            details: mapped.details,
            hint: mapped.hint,
          });
        }
      }

      if (method === 'POST') {
        try {
          const rawBody = await readJsonBody(req);
          const inputRows = Array.isArray(rawBody)
            ? rawBody
            : rawBody
              ? [rawBody]
              : [{}];
          if (inputRows.length === 0) {
            return sendJson(res, 201, wantsRepresentation ? [] : undefined);
          }

          const allKeysSet = new Set<string>();
          for (const item of inputRows) {
            for (const k of Object.keys(item)) {
              if (colMap.has(k)) allKeysSet.add(k);
            }
          }
          const insertCols = Array.from(allKeysSet);

          const isUpsertMerge = preferHeader.includes('resolution=merge-duplicates');
          const isUpsertIgnore = preferHeader.includes('resolution=ignore-duplicates');
          const onConflictParam = url.searchParams.get('on_conflict');
          const conflictCols = onConflictParam
            ? onConflictParam
                .split(',')
                .map((c) => c.trim())
                .filter(Boolean)
            : (schemaCache.primaryKeys.get(tableName) ?? ['id']);

          let conflictClause = '';
          if (isUpsertIgnore) {
            conflictClause = ` ON CONFLICT (${conflictCols.map(sanitizeIdent).join(', ')}) DO NOTHING`;
          } else if (isUpsertMerge) {
            const updateCols = insertCols.filter((c) => !conflictCols.includes(c));
            if (updateCols.length > 0) {
              const sets = updateCols.map(
                (c) => `${sanitizeIdent(c)} = EXCLUDED.${sanitizeIdent(c)}`,
              );
              conflictClause = ` ON CONFLICT (${conflictCols.map(sanitizeIdent).join(', ')}) DO UPDATE SET ${sets.join(', ')}`;
            } else {
              conflictClause = ` ON CONFLICT (${conflictCols.map(sanitizeIdent).join(', ')}) DO NOTHING`;
            }
          }

          const selectRaw = url.searchParams.get('select');
          const returningCols = (() => {
            if (!wantsRepresentation || !selectRaw || selectRaw === '*') return '*';
            const parts = selectRaw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            if (parts.length > 0 && parts.every((p) => colMap.has(p))) {
              return parts.map(sanitizeIdent).join(', ');
            }
            return '*';
          })();
          const hasEmbeddedSelect =
            wantsRepresentation && selectRaw && selectRaw !== '*' && returningCols === '*';

          const rows = await withRlsTx(authCtx, async (client) => {
            if (insertCols.length === 0) {
              const resSql = `INSERT INTO public.${sanitizeIdent(tableName)} DEFAULT VALUES RETURNING ${returningCols}`;
              const r = await client.query(resSql);
              return r.rows as Array<Record<string, unknown>>;
            }

            const params: unknown[] = [];
            const valueTuples: string[] = [];
            for (const item of inputRows) {
              const placeholders: string[] = [];
              for (const col of insertCols) {
                const colMeta = colMap.get(col);
                if (Object.prototype.hasOwnProperty.call(item, col)) {
                  params.push(serializeValueForPg(item[col], colMeta));
                  placeholders.push(`$${params.length}::${castTypeSql(colMeta)}`);
                } else {
                  placeholders.push('DEFAULT');
                }
              }
              valueTuples.push(`(${placeholders.join(', ')})`);
            }

            const sql = `INSERT INTO public.${sanitizeIdent(tableName)} (${insertCols
              .map(sanitizeIdent)
              .join(', ')}) VALUES ${valueTuples.join(', ')}${conflictClause} RETURNING ${returningCols}`;
            const inserted = await client.query(sql, params);
            const insertedRows = inserted.rows as Array<Record<string, unknown>>;

            if (hasEmbeddedSelect && selectRaw && insertedRows.length > 0) {
              const pkCol = (schemaCache.primaryKeys.get(tableName) ?? ['id'])[0]!;
              const ids = insertedRows.map((r) => r[pkCol]).filter(Boolean);
              if (ids.length > 0) {
                const ast = parseSelectExpression(selectRaw);
                const proj = buildSelectProjectionSql(schemaCache, tableName, 't', ast);
                const pkMeta = colMap.get(pkCol);
                const q = await client.query(
                  `SELECT ${proj.projectionSql} FROM public.${sanitizeIdent(tableName)} t WHERE t.${sanitizeIdent(pkCol)} = ANY($1::${castTypeSql(pkMeta)}[])`,
                  [ids],
                );
                return q.rows as Array<Record<string, unknown>>;
              }
            }
            return insertedRows;
          });

          if (!wantsRepresentation) {
            return sendEmpty(res, 201);
          }
          if (wantsSingle) {
            if (rows.length !== 1) {
              return sendJson(res, 406, {
                code: 'PGRST116',
                details: `The result contains ${rows.length} rows`,
                hint: null,
                message: 'Cannot coerce the result to a single JSON object',
              });
            }
            return sendJson(res, 201, rows[0]);
          }
          return sendJson(res, 201, rows);
        } catch (err) {
          const mapped = parsePgErrorCode(err);
          return sendJson(res, mapped.status, {
            code: mapped.code,
            message: mapped.message,
            details: mapped.details,
            hint: mapped.hint,
          });
        }
      }

      if (method === 'PATCH') {
        try {
          const body = (await readJsonBody(req)) as Record<string, unknown> | null;
          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return sendJson(res, 400, {
              code: 'PGRST102',
              message: 'Empty or invalid JSON body for PATCH',
            });
          }

          const updateCols = Object.keys(body).filter((k) => colMap.has(k));
          if (updateCols.length === 0) {
            return sendEmpty(res, 204);
          }

          const params: unknown[] = [];
          const setClauses = updateCols.map((col) => {
            const colMeta = colMap.get(col);
            params.push(serializeValueForPg(body[col], colMeta));
            return `${sanitizeIdent(col)} = $${params.length}::${castTypeSql(colMeta)}`;
          });

          const whereSql = buildWhereClause(url.searchParams, 't', colMap, params);
          const selectRaw = url.searchParams.get('select');
          const returningCols = (() => {
            if (!wantsRepresentation || !selectRaw || selectRaw === '*') return '*';
            const parts = selectRaw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            if (parts.length > 0 && parts.every((p) => colMap.has(p))) {
              return parts.map(sanitizeIdent).join(', ');
            }
            return '*';
          })();
          const hasEmbeddedSelect =
            wantsRepresentation && selectRaw && selectRaw !== '*' && returningCols === '*';

          const rows = await withRlsTx(authCtx, async (client) => {
            const sql = `UPDATE public.${sanitizeIdent(tableName)} t SET ${setClauses.join(', ')} WHERE ${whereSql} RETURNING ${returningCols}`;
            const updated = await client.query(sql, params);
            const updatedRows = updated.rows as Array<Record<string, unknown>>;

            if (hasEmbeddedSelect && selectRaw && updatedRows.length > 0) {
              const pkCol = (schemaCache.primaryKeys.get(tableName) ?? ['id'])[0]!;
              const ids = updatedRows.map((r) => r[pkCol]).filter(Boolean);
              if (ids.length > 0) {
                const ast = parseSelectExpression(selectRaw);
                const proj = buildSelectProjectionSql(schemaCache, tableName, 't', ast);
                const pkMeta = colMap.get(pkCol);
                const q = await client.query(
                  `SELECT ${proj.projectionSql} FROM public.${sanitizeIdent(tableName)} t WHERE t.${sanitizeIdent(pkCol)} = ANY($1::${castTypeSql(pkMeta)}[])`,
                  [ids],
                );
                return q.rows as Array<Record<string, unknown>>;
              }
            }
            return updatedRows;
          });

          if (!wantsRepresentation) {
            return sendEmpty(res, 204);
          }
          if (wantsSingle) {
            if (rows.length !== 1) {
              return sendJson(res, 406, {
                code: 'PGRST116',
                details: `The result contains ${rows.length} rows`,
                hint: null,
                message: 'Cannot coerce the result to a single JSON object',
              });
            }
            return sendJson(res, 200, rows[0]);
          }
          return sendJson(res, 200, rows);
        } catch (err) {
          const mapped = parsePgErrorCode(err);
          return sendJson(res, mapped.status, {
            code: mapped.code,
            message: mapped.message,
            details: mapped.details,
            hint: mapped.hint,
          });
        }
      }

      if (method === 'DELETE') {
        try {
          const params: unknown[] = [];
          const whereSql = buildWhereClause(url.searchParams, 't', colMap, params);
          const selectRaw = url.searchParams.get('select');
          const returningCols = (() => {
            if (!wantsRepresentation || !selectRaw || selectRaw === '*') return '*';
            const parts = selectRaw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            if (parts.length > 0 && parts.every((p) => colMap.has(p))) {
              return parts.map(sanitizeIdent).join(', ');
            }
            return '*';
          })();
          const rows = await withRlsTx(authCtx, async (client) => {
            const sql = `DELETE FROM public.${sanitizeIdent(tableName)} t WHERE ${whereSql} RETURNING ${returningCols}`;
            const deleted = await client.query(sql, params);
            return deleted.rows as Array<Record<string, unknown>>;
          });

          if (!wantsRepresentation) {
            return sendEmpty(res, 204);
          }
          if (wantsSingle) {
            if (rows.length !== 1) {
              return sendJson(res, 406, {
                code: 'PGRST116',
                details: `The result contains ${rows.length} rows`,
                hint: null,
                message: 'Cannot coerce the result to a single JSON object',
              });
            }
            return sendJson(res, 200, rows[0]);
          }
          return sendJson(res, 200, rows);
        } catch (err) {
          const mapped = parsePgErrorCode(err);
          return sendJson(res, mapped.status, {
            code: mapped.code,
            message: mapped.message,
            details: mapped.details,
            hint: mapped.hint,
          });
        }
      }

      return sendJson(res, 405, { message: `Method ${method} not allowed` });
    };

    const parseMultipartFile = (
      bodyBuf: Buffer,
      contentTypeHeader: string,
    ): { fileBytes: Buffer; mimeType: string } | null => {
      const m = /boundary=([^\s;]+)/i.exec(contentTypeHeader);
      if (!m || !m[1]) return null;
      const boundary = m[1].replace(/^"|"$/g, '');
      const delim = Buffer.from(`--${boundary}`);
      const firstIdx = bodyBuf.indexOf(delim);
      if (firstIdx === -1) return null;

      let pos = firstIdx + delim.length;
      while (pos < bodyBuf.length) {
        if (bodyBuf[pos] === 0x2d && bodyBuf[pos + 1] === 0x2d) break;
        if (bodyBuf[pos] === 0x0d && bodyBuf[pos + 1] === 0x0a) pos += 2;
        const headerEnd = bodyBuf.indexOf(Buffer.from('\r\n\r\n'), pos);
        if (headerEnd === -1) break;
        const headerText = bodyBuf.slice(pos, headerEnd).toString('utf8');
        const dataStart = headerEnd + 4;
        const nextDelim = bodyBuf.indexOf(Buffer.from(`\r\n--${boundary}`), dataStart);
        if (nextDelim === -1) break;
        const partBytes = bodyBuf.slice(dataStart, nextDelim);
        if (headerText.includes('filename=') || !headerText.includes('name="cacheControl"')) {
          const ctMatch = /content-type:\s*([^\r\n;]+)/i.exec(headerText);
          return {
            fileBytes: partBytes,
            mimeType: ctMatch?.[1]?.trim() ?? 'application/octet-stream',
          };
        }
        pos = nextDelim + 2 + delim.length;
      }
      return null;
    };

    const signStorageUrlToken = (
      bucket: string,
      objectPath: string,
      expiresInSeconds: number,
    ): string => {
      const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
      return signHs256Jwt({ bucket, path: objectPath, exp }, jwtSecret);
    };

    const handleStorageRequest = async (
      req: IncomingMessage,
      res: ServerResponse,
      url: URL,
    ) => {
      const subPath = url.pathname.replace(/^\/storage\/v1/, '');
      const method = req.method ?? 'GET';
      const authCtx = extractAuthContext(req);

      // Signed download: GET /storage/v1/object/sign/<bucket>/<path>?token=...
      // or /storage/v1/object/sign-download/<bucket>/<path>?token=...
      if (
        method === 'GET' &&
        (subPath.startsWith('/object/sign/') ||
          subPath.startsWith('/object/sign-download/'))
      ) {
        const prefix = subPath.startsWith('/object/sign-download/')
          ? '/object/sign-download/'
          : '/object/sign/';
        const rest = decodeURIComponent(subPath.slice(prefix.length));
        const slashIdx = rest.indexOf('/');
        if (slashIdx === -1) {
          return sendJson(res, 400, { error: 'Invalid object path' });
        }
        const bucket = rest.slice(0, slashIdx);
        const objectPath = rest.slice(slashIdx + 1);
        const token = url.searchParams.get('token') ?? '';
        const claims = verifyHs256Jwt(token, jwtSecret);
        if (
          !claims ||
          claims.bucket !== bucket ||
          claims.path !== objectPath
        ) {
          return sendJson(res, 403, {
            statusCode: '403',
            error: 'InvalidSignature',
            message: 'Invalid or expired signed storage token',
          });
        }

        const diskPath = path.resolve(storageDir, bucket, objectPath);
        if (!diskPath.startsWith(path.resolve(storageDir, bucket) + path.sep)) {
          return sendJson(res, 403, { error: 'Path traversal blocked' });
        }
        if (!fs.existsSync(diskPath)) {
          return sendJson(res, 404, {
            statusCode: '404',
            error: 'Not Found',
            message: 'Object not found',
          });
        }
        const bytes = fs.readFileSync(diskPath);
        const fileName = path.basename(objectPath);
        const downloadParam = url.searchParams.get('download');
        const disposition = downloadParam
          ? `attachment; filename="${typeof downloadParam === 'string' && downloadParam !== 'true' && downloadParam !== '' ? downloadParam : fileName}"`
          : `inline; filename="${fileName}"`;
        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Disposition': disposition,
          'Content-Length': String(bytes.byteLength),
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(bytes);
        return;
      }

      // Create signed URL: POST /storage/v1/object/sign/<bucket>/<path>
      if (method === 'POST' && subPath.startsWith('/object/sign/')) {
        const rest = decodeURIComponent(subPath.slice('/object/sign/'.length));
        const slashIdx = rest.indexOf('/');
        const body = (await readJsonBody(req)) as Record<string, unknown> | null;
        const expiresIn =
          typeof body?.expiresIn === 'number' ? body.expiresIn : 120;

        if (slashIdx === -1) {
          // Batch createSignedUrls: POST /object/sign/<bucket> { paths: [...] }
          const bucket = rest;
          const paths = Array.isArray(body?.paths)
            ? (body.paths.filter((p) => typeof p === 'string') as string[])
            : [];
          const results: Array<{
            error: string | null;
            path: string;
            signedURL: string | null;
          }> = [];
          for (const p of paths) {
            const exists = await withRlsTx(authCtx, async (client) => {
              const r = await client.query(
                `SELECT 1 FROM storage.objects WHERE bucket_id = $1 AND name = $2`,
                [bucket, p],
              );
              return r.rowCount! > 0;
            });
            if (!exists) {
              results.push({ error: 'Object not found', path: p, signedURL: null });
            } else {
              const token = signStorageUrlToken(bucket, p, expiresIn);
              results.push({
                error: null,
                path: p,
                signedURL: `/object/sign/${bucket}/${p}?token=${encodeURIComponent(token)}`,
              });
            }
          }
          return sendJson(res, 200, results);
        }

        const bucket = rest.slice(0, slashIdx);
        const objectPath = rest.slice(slashIdx + 1);
        const exists = await withRlsTx(authCtx, async (client) => {
          const r = await client.query(
            `SELECT 1 FROM storage.objects WHERE bucket_id = $1 AND name = $2`,
            [bucket, objectPath],
          );
          return r.rowCount! > 0;
        });
        if (!exists) {
          return sendJson(res, 404, {
            statusCode: '404',
            error: 'Not Found',
            message: 'Object not found or unauthorized',
          });
        }
        const token = signStorageUrlToken(bucket, objectPath, expiresIn);
        return sendJson(res, 200, {
          signedURL: `/object/sign/${bucket}/${objectPath}?token=${encodeURIComponent(token)}`,
        });
      }

      // Upload / Update / Download / Delete: /storage/v1/object/<bucket>/<path>
      if (subPath.startsWith('/object/')) {
        const rest = decodeURIComponent(subPath.slice('/object/'.length));
        const slashIdx = rest.indexOf('/');
        const bucket = slashIdx === -1 ? rest : rest.slice(0, slashIdx);
        const objectPath = slashIdx === -1 ? '' : rest.slice(slashIdx + 1);

        if (method === 'POST' || method === 'PUT') {
          if (!objectPath) {
            return sendJson(res, 400, { error: 'Object path required' });
          }
          const rawBuf = await readBodyBuffer(req);
          const reqContentType = req.headers['content-type'] ?? '';
          let fileBytes = rawBuf;
          let mimeType = reqContentType.split(';')[0]?.trim() || 'application/pdf';

          if (reqContentType.includes('multipart/form-data')) {
            const parsed = parseMultipartFile(rawBuf, reqContentType);
            if (!parsed) {
              return sendJson(res, 400, {
                statusCode: '400',
                error: 'InvalidMultipart',
                message: 'Could not parse multipart upload payload',
              });
            }
            fileBytes = parsed.fileBytes;
            mimeType = parsed.mimeType;
          }

          const bucketRes = await pool!.query<{
            file_size_limit: string | null;
            allowed_mime_types: string[] | null;
          }>(
            `SELECT file_size_limit::text, allowed_mime_types FROM storage.buckets WHERE id = $1`,
            [bucket],
          );
          const bucketMeta = bucketRes.rows[0];
          if (!bucketMeta) {
            return sendJson(res, 404, {
              statusCode: '404',
              error: 'Not Found',
              message: `Bucket ${bucket} not found`,
            });
          }
          if (
            bucketMeta.file_size_limit &&
            fileBytes.byteLength > Number.parseInt(bucketMeta.file_size_limit, 10)
          ) {
            return sendJson(res, 413, {
              statusCode: '413',
              error: 'Payload Too Large',
              message: 'The object exceeded the maximum allowed size',
            });
          }
          if (
            bucketMeta.allowed_mime_types &&
            bucketMeta.allowed_mime_types.length > 0 &&
            !bucketMeta.allowed_mime_types.includes(mimeType)
          ) {
            return sendJson(res, 415, {
              statusCode: '415',
              error: 'InvalidMimeType',
              message: `mime type ${mimeType} is not supported`,
            });
          }

          const upsert =
            method === 'PUT' ||
            String(req.headers['x-upsert'] ?? '').toLowerCase() === 'true';

          try {
            const objId = await withRlsTx(authCtx, async (client) => {
              const metaJson = JSON.stringify({
                mimetype: mimeType,
                size: fileBytes.byteLength,
              });
              if (upsert) {
                const r = await client.query<{ id: string }>(
                  `INSERT INTO storage.objects (bucket_id, name, owner, metadata)
                   VALUES ($1, $2, auth.uid(), $3::jsonb)
                   ON CONFLICT (bucket_id, name) DO UPDATE SET
                     owner = auth.uid(),
                     metadata = EXCLUDED.metadata,
                     updated_at = now()
                   RETURNING id`,
                  [bucket, objectPath, metaJson],
                );
                return r.rows[0]!.id;
              } else {
                const r = await client.query<{ id: string }>(
                  `INSERT INTO storage.objects (bucket_id, name, owner, metadata)
                   VALUES ($1, $2, auth.uid(), $3::jsonb)
                   RETURNING id`,
                  [bucket, objectPath, metaJson],
                );
                return r.rows[0]!.id;
              }
            });

            const diskPath = path.resolve(storageDir, bucket, objectPath);
            if (!diskPath.startsWith(path.resolve(storageDir, bucket) + path.sep)) {
              return sendJson(res, 403, { error: 'Path traversal blocked' });
            }
            fs.mkdirSync(path.dirname(diskPath), { recursive: true });
            fs.writeFileSync(diskPath, fileBytes);

            return sendJson(res, 200, {
              Id: objId,
              Key: `${bucket}/${objectPath}`,
            });
          } catch (err) {
            const mapped = parsePgErrorCode(err);
            return sendJson(res, mapped.status === 400 ? 403 : mapped.status, {
              statusCode: String(mapped.status),
              error: mapped.code,
              message: mapped.message,
            });
          }
        }

        if (method === 'GET') {
          if (!objectPath) {
            return sendJson(res, 400, { error: 'Object path required' });
          }
          const exists = await withRlsTx(authCtx, async (client) => {
            const r = await client.query(
              `SELECT 1 FROM storage.objects WHERE bucket_id = $1 AND name = $2`,
              [bucket, objectPath],
            );
            return r.rowCount! > 0;
          });
          if (!exists) {
            return sendJson(res, 404, {
              statusCode: '404',
              error: 'Not Found',
              message: 'Object not found or unauthorized',
            });
          }
          const diskPath = path.resolve(storageDir, bucket, objectPath);
          if (!fs.existsSync(diskPath)) {
            return sendJson(res, 404, { error: 'Object bytes missing' });
          }
          const bytes = fs.readFileSync(diskPath);
          res.writeHead(200, {
            'Content-Type': 'application/pdf',
            'Content-Disposition': `inline; filename="${path.basename(objectPath)}"`,
            'Content-Length': String(bytes.byteLength),
            'Access-Control-Allow-Origin': '*',
          });
          res.end(bytes);
          return;
        }

        if (method === 'DELETE') {
          const body = (await readJsonBody(req)) as Record<string, unknown> | null;
          const targets = objectPath
            ? [objectPath]
            : Array.isArray(body?.prefixes)
              ? (body.prefixes.filter((p) => typeof p === 'string') as string[])
              : [];

          const deleted = await withRlsTx(authCtx, async (client) => {
            const out: Array<{ name: string }> = [];
            for (const target of targets) {
              const r = await client.query<{ name: string }>(
                `DELETE FROM storage.objects WHERE bucket_id = $1 AND name = $2 RETURNING name`,
                [bucket, target],
              );
              for (const row of r.rows) {
                out.push(row);
              }
            }
            return out;
          });

          for (const d of deleted) {
            const diskPath = path.resolve(storageDir, bucket, d.name);
            if (
              diskPath.startsWith(path.resolve(storageDir, bucket) + path.sep) &&
              fs.existsSync(diskPath)
            ) {
              fs.rmSync(diskPath, { force: true });
            }
          }
          return sendJson(res, 200, deleted);
        }
      }

      return sendJson(res, 404, { error: 'Unhandled storage endpoint' });
    };

    httpServer = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(
          req.url ?? '/',
          `http://${req.headers.host ?? `127.0.0.1:${port}`}`,
        );
        if (req.method === 'OPTIONS') {
          return sendEmpty(res, 204);
        }
        if (reqUrl.pathname === '/health' || reqUrl.pathname === '/') {
          return sendJson(res, 200, { ok: true, service: 'seekrs-local-supabase' });
        }
        if (reqUrl.pathname.startsWith('/auth/v1')) {
          return await handleAuthRequest(req, res, reqUrl);
        }
        if (reqUrl.pathname.startsWith('/rest/v1')) {
          return await handleRestRequest(req, res, reqUrl);
        }
        if (reqUrl.pathname.startsWith('/storage/v1')) {
          return await handleStorageRequest(req, res, reqUrl);
        }
        return sendJson(res, 404, {
          error: 'not_found',
          path: reqUrl.pathname,
        });
      } catch (err) {
        log('Unhandled HTTP error:', err);
        return sendJson(res, 500, {
          error: 'internal_error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    });

    wss = new WebSocketServer({ noServer: true });

    httpServer.on('upgrade', (req, socket, head) => {
      const reqUrl = new URL(
        req.url ?? '/',
        `http://${req.headers.host ?? `127.0.0.1:${port}`}`,
      );
      if (reqUrl.pathname.startsWith('/realtime/v1')) {
        wss!.handleUpgrade(req, socket, head, (ws) => {
          wss!.emit('connection', ws, req);
        });
      } else {
        socket.destroy();
      }
    });

    wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      const connId = crypto.randomUUID();
      const reqUrl = new URL(
        req.url ?? '/',
        `http://${req.headers.host ?? `127.0.0.1:${port}`}`,
      );
      const tokenParam = reqUrl.searchParams.get('apikey');
      const initialClaims = tokenParam
        ? verifyHs256Jwt(tokenParam, jwtSecret)
        : null;
      const clientState: WsClientState = {
        id: connId,
        ws,
        userId: typeof initialClaims?.sub === 'string' ? initialClaims.sub : null,
        channels: new Map(),
      };
      wsClients.set(connId, clientState);

      const handleDecodedFrame = (
        joinRef: string | null,
        ref: string | null,
        topic: string,
        event: string,
        payload: Record<string, unknown>,
      ) => {
        if (topic === 'phoenix' && event === 'heartbeat') {
          sendWsFrame(ws, joinRef, ref, 'phoenix', 'phx_reply', {
            status: 'ok',
            response: {},
          });
          return;
        }

        if (event === 'access_token') {
          const accessToken =
            typeof payload?.access_token === 'string' ? payload.access_token : '';
          const claims = verifyHs256Jwt(accessToken, jwtSecret);
          if (typeof claims?.sub === 'string') {
            clientState.userId = claims.sub;
          }
          sendWsFrame(ws, joinRef, ref, topic, 'phx_reply', {
            status: 'ok',
            response: {},
          });
          return;
        }

        if (event === 'phx_join') {
          if (typeof payload?.access_token === 'string') {
            const claims = verifyHs256Jwt(payload.access_token, jwtSecret);
            if (typeof claims?.sub === 'string') {
              clientState.userId = claims.sub;
            }
          }
          const config =
            payload?.config && typeof payload.config === 'object'
              ? (payload.config as Record<string, unknown>)
              : {};
          const presenceCfg =
            config.presence && typeof config.presence === 'object'
              ? (config.presence as Record<string, unknown>)
              : {};
          const broadcastCfg =
            config.broadcast && typeof config.broadcast === 'object'
              ? (config.broadcast as Record<string, unknown>)
              : {};
          const pgRaw = Array.isArray(config.postgres_changes)
            ? config.postgres_changes
            : [];

          const assignedSubs: PgChangesSub[] = pgRaw.map((item) => {
            const obj =
              item && typeof item === 'object'
                ? (item as Record<string, unknown>)
                : {};
            pgSubCounter += 1;
            return {
              id: String(pgSubCounter),
              event: typeof obj.event === 'string' ? obj.event : '*',
              schema: typeof obj.schema === 'string' ? obj.schema : 'public',
              table: typeof obj.table === 'string' ? obj.table : undefined,
              filter: typeof obj.filter === 'string' ? obj.filter : undefined,
              select: Array.isArray(obj.select)
                ? (obj.select.filter((s) => typeof s === 'string') as string[])
                : undefined,
            };
          });

          const subTopic = topic.replace(/^realtime:/i, '');
          const presenceKey =
            typeof presenceCfg.key === 'string' && presenceCfg.key
              ? presenceCfg.key
              : clientState.userId ?? connId;
          const presenceEnabled = presenceCfg.enabled === true;

          clientState.channels.set(topic, {
            topic,
            subTopic,
            presenceKey,
            presenceEnabled,
            broadcastSelf: broadcastCfg.self === true,
            postgresChanges: assignedSubs,
          });

          const replyResponse: Record<string, unknown> = {};
          if (pgRaw.length > 0) {
            replyResponse.postgres_changes = assignedSubs.map((s) => ({
              id: s.id,
              event: s.event,
              schema: s.schema,
              ...(s.table !== undefined ? { table: s.table } : {}),
              ...(s.filter !== undefined ? { filter: s.filter } : {}),
            }));
          }

          sendWsFrame(ws, joinRef, ref, topic, 'phx_reply', {
            status: 'ok',
            response: replyResponse,
          });

          if (presenceEnabled) {
            sendWsFrame(
              ws,
              null,
              null,
              topic,
              'presence_state',
              serializePresenceTopic(topic),
            );
          }
          return;
        }

        if (event === 'phx_leave') {
          const ch = clientState.channels.get(topic);
          if (ch) {
            const topicMap = presenceState.get(topic);
            if (topicMap) {
              const entries = topicMap.get(ch.presenceKey) ?? [];
              const removed = entries.filter((e) => e.connId === connId);
              const kept = entries.filter((e) => e.connId !== connId);
              if (kept.length > 0) topicMap.set(ch.presenceKey, kept);
              else topicMap.delete(ch.presenceKey);
              if (removed.length > 0) {
                broadcastPresenceDiff(
                  topic,
                  {},
                  {
                    [ch.presenceKey]: {
                      metas: removed.map((e) => ({
                        ...e.payload,
                        phx_ref: e.phx_ref,
                      })),
                    },
                  },
                );
              }
            }
            clientState.channels.delete(topic);
          }
          sendWsFrame(ws, joinRef, ref, topic, 'phx_reply', {
            status: 'ok',
            response: {},
          });
          return;
        }

        if (event === 'presence') {
          const ch = clientState.channels.get(topic);
          const pEvent =
            typeof payload?.event === 'string' ? payload.event : 'track';
          if (ch) {
            let topicMap = presenceState.get(topic);
            if (!topicMap) {
              topicMap = new Map();
              presenceState.set(topic, topicMap);
            }
            const existing = topicMap.get(ch.presenceKey) ?? [];
            const prevForConn = existing.filter((e) => e.connId === connId);
            const others = existing.filter((e) => e.connId !== connId);

            if (pEvent === 'track') {
              const pPayload =
                payload?.payload && typeof payload.payload === 'object'
                  ? (payload.payload as Record<string, unknown>)
                  : {};
              const phxRef = crypto.randomBytes(6).toString('hex');
              const newEntry: PresenceEntry = {
                connId,
                key: ch.presenceKey,
                phx_ref: phxRef,
                payload: pPayload,
              };
              topicMap.set(ch.presenceKey, [...others, newEntry]);
              broadcastPresenceDiff(
                topic,
                {
                  [ch.presenceKey]: {
                    metas: [{ ...pPayload, phx_ref: phxRef }],
                  },
                },
                prevForConn.length > 0
                  ? {
                      [ch.presenceKey]: {
                        metas: prevForConn.map((e) => ({
                          ...e.payload,
                          phx_ref: e.phx_ref,
                        })),
                      },
                    }
                  : {},
              );
            } else if (pEvent === 'untrack') {
              if (others.length > 0) topicMap.set(ch.presenceKey, others);
              else topicMap.delete(ch.presenceKey);
              if (prevForConn.length > 0) {
                broadcastPresenceDiff(
                  topic,
                  {},
                  {
                    [ch.presenceKey]: {
                      metas: prevForConn.map((e) => ({
                        ...e.payload,
                        phx_ref: e.phx_ref,
                      })),
                    },
                  },
                );
              }
            }
          }
          sendWsFrame(ws, joinRef, ref, topic, 'phx_reply', {
            status: 'ok',
            response: {},
          });
          return;
        }

        if (event === 'broadcast') {
          for (const target of wsClients.values()) {
            const targetCh = target.channels.get(topic);
            if (!targetCh) continue;
            if (target.id === connId && !targetCh.broadcastSelf) continue;
            sendWsFrame(target.ws, null, null, topic, 'broadcast', payload);
          }
          sendWsFrame(ws, joinRef, ref, topic, 'phx_reply', {
            status: 'ok',
            response: {},
          });
          return;
        }
      };

      ws.on('message', (data: RawData, isBinary: boolean) => {
        try {
          if (isBinary) {
            const buf = Buffer.isBuffer(data)
              ? data
              : Array.isArray(data)
                ? Buffer.concat(data)
                : Buffer.from(data);
            if (buf.length >= 7 && buf.readUInt8(0) === 3) {
              const joinRefLen = buf.readUInt8(1);
              const refLen = buf.readUInt8(2);
              const topicLen = buf.readUInt8(3);
              const userEventLen = buf.readUInt8(4);
              const metaLen = buf.readUInt8(5);
              const encodingType = buf.readUInt8(6);
              let off = 7;
              const joinRef = buf.subarray(off, off + joinRefLen).toString('utf8') || null;
              off += joinRefLen;
              const ref = buf.subarray(off, off + refLen).toString('utf8') || null;
              off += refLen;
              const topic = buf.subarray(off, off + topicLen).toString('utf8');
              off += topicLen;
              const userEvent = buf.subarray(off, off + userEventLen).toString('utf8');
              off += userEventLen + metaLen;
              const bodyRaw = buf.subarray(off);
              const decodedPayload =
                encodingType === 1
                  ? (JSON.parse(bodyRaw.toString('utf8')) as unknown)
                  : bodyRaw.toString('base64');
              handleDecodedFrame(joinRef, ref, topic, 'broadcast', {
                type: 'broadcast',
                event: userEvent,
                payload: decodedPayload,
              });
            }
            return;
          }

          const text = data.toString();
          const parsed = JSON.parse(text) as unknown;
          if (Array.isArray(parsed) && parsed.length >= 5) {
            const [joinRef, ref, topic, event, payload] = parsed as [
              string | null,
              string | null,
              string,
              string,
              Record<string, unknown>,
            ];
            handleDecodedFrame(joinRef, ref, topic, event, payload ?? {});
          }
        } catch (err) {
          log('WS frame parse error:', err);
        }
      });

      ws.on('close', () => {
        for (const ch of clientState.channels.values()) {
          const topicMap = presenceState.get(ch.topic);
          if (!topicMap) continue;
          const entries = topicMap.get(ch.presenceKey) ?? [];
          const removed = entries.filter((e) => e.connId === connId);
          const kept = entries.filter((e) => e.connId !== connId);
          if (kept.length > 0) topicMap.set(ch.presenceKey, kept);
          else topicMap.delete(ch.presenceKey);
          if (removed.length > 0) {
            broadcastPresenceDiff(
              ch.topic,
              {},
              {
                [ch.presenceKey]: {
                  metas: removed.map((e) => ({
                    ...e.payload,
                    phx_ref: e.phx_ref,
                  })),
                },
              },
            );
          }
        }
        wsClients.delete(connId);
      });
    });

    await new Promise<void>((resolve, reject) => {
      httpServer!.once('error', reject);
      httpServer!.listen(port, '127.0.0.1', () => resolve());
    });

    const boundAddress = httpServer.address();
    const actualPort =
      boundAddress && typeof boundAddress !== 'string' ? boundAddress.port : port;
    const gatewayUrl = `http://127.0.0.1:${actualPort}`;
    log(`Local Supabase Gateway listening on ${gatewayUrl}`);

    const resetDatabase = async (opts?: { applySeedSql?: boolean }) => {
      await pool!.query(`
        TRUNCATE TABLE
          public.external_stats_cache,
          public.activity_events,
          public.resume_comments,
          public.question_comments,
          public.question_progress,
          public.interview_questions,
          public.mock_rubrics,
          public.mock_approvals,
          public.mock_slot_availability,
          public.mock_slots,
          public.mock_proposals,
          public.job_member_statuses,
          public.job_upvotes,
          public.job_pins,
          public.jobs,
          public.squad_members,
          public.squads,
          storage.objects
        RESTART IDENTITY CASCADE
      `);
      fs.rmSync(storageDir, { recursive: true, force: true });
      fs.mkdirSync(storageDir, { recursive: true });
      if (opts?.applySeedSql) {
        await seedMockData();
      }
      schemaCache = await introspectSchema(pool!);
    };

    const stop = async () => {
      if (stopped) return;
      stopped = true;
      log('Stopping Local Supabase Gateway & Postgres container...');
      try {
        for (const client of wsClients.values()) {
          client.ws.terminate();
        }
        wsClients.clear();
        if (wss) {
          await new Promise<void>((resolve) => wss!.close(() => resolve()));
        }
        if (httpServer) {
          await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
        }
        if (listenerClient) {
          await listenerClient.end();
        }
        if (pool) {
          await pool.end();
        }
      } catch {
        // ignore close errors
      }
      try {
        execFileSync(runtime, ['stop', '-t', '2', containerId], { stdio: 'ignore' });
      } catch {
        // ignore if already stopped
      }
      try {
        fs.rmSync(storageDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    };

    return {
      gatewayUrl,
      port: actualPort,
      pgConnectionString,
      containerId,
      runtime,
      anonKey,
      serviceRoleKey,
      jwtSecret,
      storageDir,
      pool,
      personas: E2E_PERSONAS,
      createSessionForUser,
      seedMockData,
      resetDatabase,
      stop,
    };
  } catch (err) {
    await cleanupOnError();
    throw err;
  }
}
