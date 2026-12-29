import fs from 'node:fs';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import {
  E2E_RUNTIME_STATE_PATH,
  type E2ERuntimeState,
} from '../global-setup';
import {
  createGatewayKeys,
  DEFAULT_E2E_JWT_SECRET,
  DEFAULT_E2E_SUPABASE_PORT,
  E2E_PERSONAS,
} from '../local-supabase-server';

export type PersonaKey = keyof typeof E2E_PERSONAS | 'seedAlex' | 'seedMaya';

export interface PersonaInfo {
  id: string;
  email: string;
  displayName: string;
  oauthKey?: keyof typeof E2E_PERSONAS;
}

export const TEST_PERSONAS: Record<PersonaKey, PersonaInfo> = {
  userA: {
    id: E2E_PERSONAS.userA.id,
    email: E2E_PERSONAS.userA.email,
    displayName: E2E_PERSONAS.userA.displayName,
    oauthKey: 'userA',
  },
  userB: {
    id: E2E_PERSONAS.userB.id,
    email: E2E_PERSONAS.userB.email,
    displayName: E2E_PERSONAS.userB.displayName,
    oauthKey: 'userB',
  },
  userC: {
    id: E2E_PERSONAS.userC.id,
    email: E2E_PERSONAS.userC.email,
    displayName: E2E_PERSONAS.userC.displayName,
    oauthKey: 'userC',
  },
  seedAlex: {
    id: '11111111-1111-4111-8111-111111111101',
    email: 'alex@seed.seekrs.app',
    displayName: 'Alex Chen',
  },
  seedMaya: {
    id: '11111111-1111-4111-8111-111111111102',
    email: 'maya@seed.seekrs.app',
    displayName: 'Maya Patel',
  },
};

export function getRuntimeConfig(): {
  gatewayUrl: string;
  anonKey: string;
  serviceRoleKey: string;
} {
  if (fs.existsSync(E2E_RUNTIME_STATE_PATH)) {
    const raw = fs.readFileSync(E2E_RUNTIME_STATE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as E2ERuntimeState;
    return {
      gatewayUrl: parsed.gatewayUrl,
      anonKey: parsed.anonKey,
      serviceRoleKey: parsed.serviceRoleKey,
    };
  }
  const { anonKey, serviceRoleKey } = createGatewayKeys(DEFAULT_E2E_JWT_SECRET);
  return {
    gatewayUrl:
      process.env.E2E_GATEWAY_URL ??
      process.env.NEXT_PUBLIC_SUPABASE_URL ??
      `http://127.0.0.1:${DEFAULT_E2E_SUPABASE_PORT}`,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? anonKey,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? serviceRoleKey,
  };
}

function toBase64Url(str: string): string {
  return Buffer.from(str, 'utf8')
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function getSupabaseStorageKey(supabaseUrl: string): string {
  const host = new URL(supabaseUrl).hostname;
  const projectRef = host.split('.')[0] ?? '127';
  return `sb-${projectRef}-auth-token`;
}

function chunkCookieValue(
  name: string,
  value: string,
  maxChunkSize = 3180,
): Array<{ name: string; value: string }> {
  const encoded = encodeURIComponent(value);
  if (encoded.length <= maxChunkSize) {
    return [{ name, value }];
  }
  const chunks: Array<{ name: string; value: string }> = [];
  let cursor = 0;
  let index = 0;
  while (cursor < value.length) {
    let sliceLen = maxChunkSize;
    while (
      sliceLen > 1 &&
      encodeURIComponent(value.slice(cursor, cursor + sliceLen)).length >
        maxChunkSize
    ) {
      sliceLen = Math.floor(sliceLen * 0.8);
    }
    chunks.push({
      name: `${name}.${index}`,
      value: value.slice(cursor, cursor + sliceLen),
    });
    cursor += sliceLen;
    index += 1;
  }
  return chunks;
}

export async function fetchPersonaSession(personaKey: PersonaKey) {
  const persona = TEST_PERSONAS[personaKey];
  const { gatewayUrl, anonKey } = getRuntimeConfig();

  const res = await fetch(`${gatewayUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: anonKey,
    },
    body: JSON.stringify({
      email: persona.email,
      password: 'e2e-password',
    }),
  });
  if (!res.ok) {
    throw new Error(
      `Failed to mint session for ${persona.email}: ${res.status} ${await res.text()}`,
    );
  }
  const session = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    expires_at: number;
    token_type: string;
    user: Record<string, unknown>;
  };
  return { session, gatewayUrl, anonKey, persona };
}

export async function authenticateContext(
  context: BrowserContext,
  personaKey: PersonaKey,
  baseUrl = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3100',
) {
  const { session, gatewayUrl, anonKey, persona } =
    await fetchPersonaSession(personaKey);
  const storageKey = getSupabaseStorageKey(gatewayUrl);
  const cookiePayload = `base64-${toBase64Url(JSON.stringify(session))}`;
  const chunks = chunkCookieValue(storageKey, cookiePayload);
  const appUrl = new URL(baseUrl);

  await context.addCookies(
    chunks.map((c) => ({
      name: c.name,
      value: c.value,
      domain: appUrl.hostname,
      path: '/',
      httpOnly: false,
      sameSite: 'Lax' as const,
    })),
  );

  return { session, gatewayUrl, anonKey, persona };
}

export async function createAuthenticatedContext(
  browser: Browser,
  personaKey: PersonaKey,
  options: {
    baseUrl?: string;
    viewport?: { width: number; height: number };
    reducedMotion?: 'reduce' | 'no-preference';
  } = {},
): Promise<{
  context: BrowserContext;
  page: Page;
  accessToken: string;
  userId: string;
  displayName: string;
}> {
  const context = await browser.newContext({
    viewport: options.viewport ?? { width: 1280, height: 800 },
    reducedMotion: options.reducedMotion,
  });
  const auth = await authenticateContext(context, personaKey, options.baseUrl);
  const page = await context.newPage();
  return {
    context,
    page,
    accessToken: auth.session.access_token,
    userId: auth.persona.id,
    displayName: auth.persona.displayName,
  };
}

export async function signInViaLoginUi(
  page: Page,
  personaKey: 'userA' | 'userB' | 'userC',
  nextPath?: string,
): Promise<void> {
  const loginUrl = nextPath
    ? `/login?next=${encodeURIComponent(nextPath)}`
    : '/login';
  await page.goto(loginUrl);
  const oauthBtn = page
    .getByRole('button', { name: /github|google/i })
    .or(page.getByRole('link', { name: /github|google/i }))
    .first();
  await oauthBtn.click();
  await page.waitForSelector(`[data-testid="e2e-login-${personaKey}"]`);
  await page.getByTestId(`e2e-login-${personaKey}`).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/auth/callback') && !u.port.includes('54321'));
}

export async function gatewayRest(
  pathWithQuery: string,
  options: {
    method?: string;
    accessToken?: string;
    useServiceRole?: boolean;
    body?: unknown;
    prefer?: string;
  } = {},
) {
  const { gatewayUrl, anonKey, serviceRoleKey } = getRuntimeConfig();
  const bearer = options.useServiceRole
    ? serviceRoleKey
    : options.accessToken ?? anonKey;
  const headers: Record<string, string> = {
    apikey: anonKey,
    Authorization: `Bearer ${bearer}`,
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.prefer) {
    headers['Prefer'] = options.prefer;
  }
  const res = await fetch(`${gatewayUrl}/rest/v1${pathWithQuery}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
  }
  return { status: res.status, ok: res.ok, data: json };
}

export async function createIsolatedSquad(
  accessToken: string,
  name: string,
  targetSeason = 'Summer 2026',
  roleFocus = 'SWE Intern',
): Promise<{ id: string; name: string; invite_code: string }> {
  const res = await gatewayRest('/rpc/create_squad_with_owner', {
    method: 'POST',
    accessToken,
    body: {
      p_name: name,
      p_target_season: targetSeason,
      p_role_focus: roleFocus,
    },
  });
  if (!res.ok || !res.data || typeof res.data !== 'object') {
    throw new Error(
      `Failed to create squad via RPC: ${res.status} ${JSON.stringify(res.data)}`,
    );
  }
  return res.data as { id: string; name: string; invite_code: string };
}

export async function joinSquadViaRpc(
  accessToken: string,
  inviteCode: string,
): Promise<{ id: string; name: string; invite_code: string }> {
  const res = await gatewayRest('/rpc/join_squad_by_invite_code', {
    method: 'POST',
    accessToken,
    body: { p_invite_code: inviteCode },
  });
  if (!res.ok || !res.data || typeof res.data !== 'object') {
    throw new Error(
      `Failed to join squad via RPC: ${res.status} ${JSON.stringify(res.data)}`,
    );
  }
  return res.data as { id: string; name: string; invite_code: string };
}
