import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { uuidSchema } from '../src/lib/validators/common';
import {
  workbookSyncModeSchema,
  type WORKBOOK_SYNC_MODES,
} from '../src/lib/validators/workbook';

const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
}
dotenv.config();

type SyncMode = (typeof WORKBOOK_SYNC_MODES)[number];

interface ParsedCliArgs {
  squadId: string;
  mode: SyncMode;
  tabs?: string[];
}

function printUsage(): void {
  console.error(
    'Usage: npm run sync:workbook -- --squad <uuid> [--mode dry_run|pull|push|two_way] [--tabs Tab1,Tab2] [--dry-run]',
  );
}

function parseArgs(argv: string[]): ParsedCliArgs {
  let squadRaw: string | undefined;
  let modeRaw: string | undefined;
  let tabsRaw: string | undefined;
  let dryRunFlag = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;

    if (arg === '--dry-run') {
      dryRunFlag = true;
      continue;
    }

    if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    }

    if (arg === '--squad') {
      squadRaw = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg.startsWith('--squad=')) {
      squadRaw = arg.slice('--squad='.length);
      continue;
    }

    if (arg === '--mode') {
      modeRaw = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg.startsWith('--mode=')) {
      modeRaw = arg.slice('--mode='.length);
      continue;
    }

    if (arg === '--tabs') {
      tabsRaw = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg.startsWith('--tabs=')) {
      tabsRaw = arg.slice('--tabs='.length);
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  const squadParsed = uuidSchema.safeParse(squadRaw);
  if (!squadParsed.success) {
    throw new Error('Missing or invalid --squad <uuid> argument.');
  }

  const resolvedModeRaw = dryRunFlag ? 'dry_run' : (modeRaw ?? 'two_way');
  const modeParsed = workbookSyncModeSchema.safeParse(resolvedModeRaw);
  if (!modeParsed.success) {
    throw new Error(
      `Invalid --mode "${resolvedModeRaw}". Expected one of: dry_run, pull, push, two_way.`,
    );
  }

  let tabs: string[] | undefined;
  if (tabsRaw !== undefined) {
    const list = tabsRaw
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (list.length > 0) {
      tabs = list;
    }
  }

  return {
    squadId: squadParsed.data,
    mode: modeParsed.data,
    tabs,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const { runWorkbookSync } = await import('../src/lib/workbook/engine');

  const result = await runWorkbookSync({
    squadId: args.squadId,
    mode: args.mode,
    tabs: args.tabs,
    useAdmin: true,
  });

  console.table([
    {
      squadId: args.squadId,
      mode: args.mode,
      ok: result.ok,
      status: result.status,
      tabs: result.tabsProcessed.join(', ') || '(none)',
      inserted: result.insertedCount,
      updated: result.updatedCount,
      pushed: result.pushedCount,
      archived: result.archivedCount,
      conflicts: result.conflictCount,
    },
  ]);

  if (result.preview) {
    console.log('\nDiscovered Tabs:');
    console.table(
      result.preview.tabs.map((tab) => ({
        tabName: tab.tabName,
        suggestedType: tab.suggestedType,
        rows: tab.rowCount,
        toInsert: tab.toInsert,
        toUpdate: tab.toUpdate,
        toSkip: tab.toSkip,
        toArchive: tab.toArchive,
        headers: tab.headers.slice(0, 6).join(', '),
      })),
    );

    if (result.preview.warnings.length > 0) {
      console.warn('\nWarnings:');
      for (const warning of result.preview.warnings) {
        console.warn(`  - ${warning}`);
      }
    }
  }

  if (!result.ok) {
    console.error(`\nSync failed: ${result.error ?? 'Unknown error'}`);
    process.exitCode = 1;
    return;
  }

  process.exitCode = 0;
}

main().catch((err) => {
  printUsage();
  const message = err instanceof Error ? err.message : 'Unexpected workbook sync CLI error';
  console.error(`[sync:workbook] ${message}`);
  process.exit(1);
});
