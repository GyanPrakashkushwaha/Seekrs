import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createGatewayKeys,
  DEFAULT_E2E_JWT_SECRET,
  DEFAULT_E2E_SUPABASE_PORT,
  E2E_PERSONAS,
  startLocalSupabaseServer,
  type LocalSupabaseHandle,
} from './local-supabase-server';

export const E2E_RUNTIME_STATE_PATH = path.join(
  os.tmpdir(),
  'seekrs-e2e-runtime.json',
);

export interface E2ERuntimeState {
  external: boolean;
  gatewayUrl: string;
  anonKey: string;
  serviceRoleKey: string;
  pgConnectionString: string | null;
  containerId: string | null;
  runtime: string | null;
}

declare global {
  var __seekrsE2EServer: LocalSupabaseHandle | undefined;
}

export async function runTeardown(): Promise<void> {
  const handle = globalThis.__seekrsE2EServer;
  if (handle) {
    globalThis.__seekrsE2EServer = undefined;
    await handle.stop();
  }
  try {
    if (fs.existsSync(E2E_RUNTIME_STATE_PATH)) {
      fs.rmSync(E2E_RUNTIME_STATE_PATH, { force: true });
    }
  } catch {
    // ignore cleanup error
  }
}

export default async function globalSetup() {
  const externalUrl = process.env.E2E_SUPABASE_URL;
  if (externalUrl) {
    const anonKey =
      process.env.E2E_SUPABASE_ANON_KEY ??
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
      createGatewayKeys(DEFAULT_E2E_JWT_SECRET).anonKey;
    const serviceRoleKey =
      process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ??
      process.env.SUPABASE_SERVICE_ROLE_KEY ??
      createGatewayKeys(DEFAULT_E2E_JWT_SECRET).serviceRoleKey;

    const state: E2ERuntimeState = {
      external: true,
      gatewayUrl: externalUrl,
      anonKey,
      serviceRoleKey,
      pgConnectionString: process.env.E2E_PG_URL ?? null,
      containerId: null,
      runtime: null,
    };
    fs.writeFileSync(E2E_RUNTIME_STATE_PATH, JSON.stringify(state, null, 2));
    process.env.NEXT_PUBLIC_SUPABASE_URL = externalUrl;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anonKey;
    process.env.SUPABASE_SERVICE_ROLE_KEY = serviceRoleKey;
    process.env.E2E_GATEWAY_URL = externalUrl;
    return async () => {
      await runTeardown();
    };
  }

  const port = Number.parseInt(
    process.env.E2E_SUPABASE_PORT ?? String(DEFAULT_E2E_SUPABASE_PORT),
    10,
  );

  const handle = await startLocalSupabaseServer({
    port,
    applySeedSql: true,
  });

  globalThis.__seekrsE2EServer = handle;

  const state: E2ERuntimeState = {
    external: false,
    gatewayUrl: handle.gatewayUrl,
    anonKey: handle.anonKey,
    serviceRoleKey: handle.serviceRoleKey,
    pgConnectionString: handle.pgConnectionString,
    containerId: handle.containerId,
    runtime: handle.runtime,
  };
  fs.writeFileSync(E2E_RUNTIME_STATE_PATH, JSON.stringify(state, null, 2));

  process.env.NEXT_PUBLIC_SUPABASE_URL = handle.gatewayUrl;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = handle.anonKey;
  process.env.SUPABASE_SERVICE_ROLE_KEY = handle.serviceRoleKey;
  process.env.E2E_GATEWAY_URL = handle.gatewayUrl;
  process.env.E2E_PG_URL = handle.pgConnectionString;

  console.log(
    `[e2e:setup] Gateway ready at ${handle.gatewayUrl} with personas: ${Object.values(
      E2E_PERSONAS,
    )
      .map((p) => p.email)
      .join(', ')}`,
  );

  return async () => {
    await runTeardown();
  };
}
