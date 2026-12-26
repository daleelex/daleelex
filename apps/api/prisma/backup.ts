import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The connection as libpq environment variables. pg_dump rejects Prisma's own URL
 * parameters (`?schema=`), and a URL on its command line would show the password in `ps`.
 */
export function pgEnvironment(url: string): Record<string, string> {
  const parsed = new URL(url);
  const { searchParams: params } = parsed;
  const env: Record<string, string> = {
    // `?host=` overrides the URL's own host in Prisma. libpq wants IPv6 without brackets.
    PGHOST: params.get('host') ?? parsed.hostname.replace(/^\[|\]$/g, ''),
    PGPORT: parsed.port || '5432',
    PGUSER: decodeURIComponent(parsed.username),
    PGPASSWORD: decodeURIComponent(parsed.password),
    PGDATABASE: decodeURIComponent(parsed.pathname.slice(1)),
  };
  const sslMode = params.get('sslmode');
  if (sslMode) env.PGSSLMODE = sslMode;
  return env;
}

/** Dumps the whole database into `directory` and returns the file. Throws if it cannot. */
export function backUpDatabase(url: string, directory: string, now = new Date()): string {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, `before-demo-data-${now.toISOString().replace(/[:.]/g, '-')}.dump`);

  const run = (command: string, args: string[]) => {
    const { error, status, stderr } = spawnSync(command, args, {
      env: { ...process.env, ...pgEnvironment(url) },
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    if (error || status !== 0) {
      throw new Error(`${command} failed: ${error?.message ?? stderr.trim()}`);
    }
  };

  run('pg_dump', ['--format=custom', '--no-password', `--file=${file}`]);
  chmodSync(file, 0o600);
  // Reads the archive back, so a truncated dump is caught before anything is written.
  run('pg_restore', ['--list', file]);
  if (statSync(file).size === 0) throw new Error('pg_dump wrote an empty file.');
  return file;
}
