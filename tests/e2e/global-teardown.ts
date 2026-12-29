import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import {
  E2E_RUNTIME_STATE_PATH,
  runTeardown,
  type E2ERuntimeState,
} from './global-setup';

export default async function globalTeardown(): Promise<void> {
  if (globalThis.__seekrsE2EServer) {
    await runTeardown();
    return;
  }

  if (fs.existsSync(E2E_RUNTIME_STATE_PATH)) {
    try {
      const raw = fs.readFileSync(E2E_RUNTIME_STATE_PATH, 'utf8');
      const state = JSON.parse(raw) as E2ERuntimeState;
      if (state.containerId && state.runtime) {
        execFileSync(state.runtime, ['stop', '-t', '2', state.containerId], {
          stdio: 'ignore',
        });
      }
    } catch {
      // ignore if container already stopped
    } finally {
      fs.rmSync(E2E_RUNTIME_STATE_PATH, { force: true });
    }
  }
}
