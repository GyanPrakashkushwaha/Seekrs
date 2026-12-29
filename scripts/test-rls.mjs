import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import pg from 'pg';

const PG_IMAGE = 'docker.io/library/postgres:16-alpine';
const DB_USER = 'postgres';
const DB_PASS = 'postgres';
const DB_NAME = 'seekrs_rls';

function detectRuntime() {
  const candidates = process.env.CONTAINER_RUNTIME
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

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Unable to allocate ephemeral port')));
        return;
      }
      const { port } = address;
      server.close(() => resolve(port));
    });
  });
}

async function waitForPostgres(connectionString, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    const client = new pg.Client({ connectionString });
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
        // ignore cleanup errors while polling
      }
      await new Promise((r) => setTimeout(r, 350));
    }
  }
  throw new Error(`Postgres failed to become ready within ${timeoutMs}ms: ${lastError?.message}`);
}

async function applySqlFile(client, filePath) {
  const sql = fs.readFileSync(filePath, 'utf8');
  await client.query(sql);
}

async function main() {
  const runtime = detectRuntime();
  const port = await getFreePort();
  const containerName = `seekrs-rls-${Date.now()}-${process.pid}`;
  const connectionString = `postgresql://${DB_USER}:${DB_PASS}@127.0.0.1:${port}/${DB_NAME}`;

  console.log(`[test:rls] Using ${runtime} with ${PG_IMAGE} on 127.0.0.1:${port}`);

  let containerId = '';
  try {
    containerId = execFileSync(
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
        `127.0.0.1:${port}:5432`,
        PG_IMAGE,
      ],
      { encoding: 'utf8' },
    ).trim();

    await waitForPostgres(connectionString);

    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
      const shimPath = path.resolve(process.cwd(), 'tests/rls/00_supabase_shim.sql');
      await applySqlFile(client, shimPath);

      const migrationsDir = path.resolve(process.cwd(), 'supabase/migrations');
      const migrationFiles = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();

      for (const file of migrationFiles) {
        console.log(`[test:rls] Applying migration ${file}`);
        await applySqlFile(client, path.join(migrationsDir, file));
      }
    } finally {
      await client.end();
    }

    const vitestRes = spawnSync(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      ['vitest', 'run', '--config', 'vitest.rls.config.ts'],
      {
        stdio: 'inherit',
        env: {
          ...process.env,
          TEST_DATABASE_URL: connectionString,
        },
      },
    );

    if (vitestRes.status !== 0) {
      process.exitCode = vitestRes.status ?? 1;
    }
  } finally {
    if (containerId) {
      try {
        execFileSync(runtime, ['stop', '-t', '2', containerId], { stdio: 'ignore' });
      } catch {
        // ignore if already stopped
      }
    }
  }
}

main().catch((err) => {
  console.error('[test:rls] Fatal error:', err);
  process.exit(1);
});
