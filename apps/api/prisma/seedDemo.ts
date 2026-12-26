// Adds the sample catalogue to a database, or takes it away again.
//
//   (no flags)          add whatever is missing
//   --remove            delete the sample rows
//   --preview           with either: say what would happen, and change nothing
//   --backup-dir <dir>  dump the database there first, and stop if that fails
//   --allow-remote      write to a database that is not on this machine
import '../src/env.js';
import { parseArgs } from 'node:util';
import { Prisma, PrismaClient } from '@prisma/client';
import { backUpDatabase } from './backup.js';
import { isLocalDatabase } from './demoCatalog.js';
import { applyLoad, applyRemoval, countOwnRows, planLoad, planRemoval } from './demoData.js';

const counts = (plan: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(plan).map(([key, value]) => [key, Array.isArray(value) ? value.length : value]),
  );

async function main(prisma: PrismaClient) {
  const { values: options } = parseArgs({
    options: {
      remove: { type: 'boolean', default: false },
      preview: { type: 'boolean', default: false },
      'backup-dir': { type: 'string' },
      'allow-remote': { type: 'boolean', default: false },
    },
  });
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set.');
  if (!options.preview && !options['allow-remote'] && !isLocalDatabase(url)) {
    throw new Error('DATABASE_URL is not a local database. Pass --allow-remote to change it.');
  }

  if (!options.preview && options['backup-dir'] !== undefined) {
    if (!options['backup-dir']) throw new Error('--backup-dir needs a directory.');
    console.log('Backup written:', backUpDatabase(url, options['backup-dir']));
  }

  await prisma.$transaction(
    async (tx) => {
      // The database itself then refuses any write, whatever the code below does.
      if (options.preview) await tx.$executeRaw`SET TRANSACTION READ ONLY`;

      console.log('Not sample data, and never touched:', await countOwnRows(tx));
      if (options.remove) {
        const plan = await planRemoval(tx);
        if (!options.preview) await applyRemoval(tx, plan);
        console.log(options.preview ? 'Would remove:' : 'Removed:', counts(plan));
      } else {
        const plan = await planLoad(tx);
        if (!options.preview) await applyLoad(tx, plan);
        console.log(options.preview ? 'Would add:' : 'Added:', counts(plan));
      }
    },
    // Repeatable read, so the plan cannot go stale between being made and applied.
    { timeout: 60_000, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}

const prisma = new PrismaClient();
main(prisma)
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
