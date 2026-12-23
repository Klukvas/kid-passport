// The whole client end-to-end run: Postgres when none listens, the three builds, then Playwright.
// Arguments are passed on to `playwright test`.
import { execFile, execFileSync } from 'node:child_process';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PORTS } from './ports.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = process.env.POSTGRES_PORT ?? '5432';
const options = { cwd: root, stdio: 'inherit', env: { ...process.env, POSTGRES_PORT: port } };

const listening = () =>
  new Promise((done) => {
    const socket = connect(Number(port), '127.0.0.1');
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('close', () => done(false));
    socket.once('connect', () => socket.destroy());
  });

async function build(args, env = {}) {
  try {
    await promisify(execFile)(args[0], args.slice(1), {
      cwd: root,
      env: { ...process.env, ...env },
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    process.stderr.write(`${error.stdout}\n${error.stderr}\n`);
    throw new Error(`failed: ${args.join(' ')}`, { cause: error });
  }
}

// A database that is already running belongs to someone else and stays up.
const startDatabase = !process.env.E2E_DATABASE_URL && !(await listening());
if (startDatabase) execFileSync('scripts/dev-services.sh', ['up'], options);
try {
  execFileSync('pnpm', ['build:libs'], options);
  await Promise.all([
    build(['pnpm', '--filter', 'api', 'build']),
    // The site's proxy target is fixed when it is built.
    build(['pnpm', '--filter', 'web', 'build'], {
      API_INTERNAL_URL: `http://127.0.0.1:${PORTS.api}`,
    }),
    build(['node', 'e2e/support/export.mjs']),
  ]);
  execFileSync(
    'pnpm',
    [
      'exec',
      'playwright',
      'test',
      '-c',
      'e2e/playwright.config.ts',
      '--trace',
      'off',
      ...process.argv.slice(2),
    ],
    options,
  );
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
} finally {
  if (startDatabase) execFileSync('scripts/dev-services.sh', ['down'], options);
}
