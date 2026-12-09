import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const localPnpm = resolve(root, 'work/e0/tools/node_modules/pnpm/bin/pnpm.cjs');

function runPnpm(args, extraEnv = {}) {
  const env = {
    ...process.env,
    ...(process.env.VERCEL === '1' ? { npm_config_engine_strict: 'false' } : {}),
    ...extraEnv,
  };
  if (existsSync(localPnpm)) {
    execFileSync(process.execPath, [localPnpm, ...args], { cwd: root, env, stdio: 'inherit' });
    return;
  }
  const npmExec = process.env.npm_execpath;
  if (npmExec && /\.[cm]?js$/.test(npmExec)) {
    execFileSync(process.execPath, [npmExec, ...args], { cwd: root, env, stdio: 'inherit' });
    return;
  }
  execFileSync(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', args, {
    cwd: root,
    env,
    stdio: 'inherit',
  });
}

runPnpm([
  '--filter',
  '@eventflow/ui',
  '--filter',
  '@eventflow/event-contracts',
  '--filter',
  '@eventflow/api-client',
  '--filter',
  '@eventflow/seat-map',
  'build',
]);

runPnpm(['--filter', '@eventflow/organizer', 'build']);

const organizerDist = resolve(root, 'apps/organizer/dist');
const storefrontOrganizerDir = resolve(root, 'apps/storefront/public/organizer');
rmSync(storefrontOrganizerDir, { recursive: true, force: true });
cpSync(organizerDist, storefrontOrganizerDir, { recursive: true });

runPnpm(['--filter', '@eventflow/storefront', 'build'], {
  EVENTFLOW_DEMO_MODE: process.env.EVENTFLOW_DEMO_MODE ?? 'true',
  SEARCH_ENABLED: process.env.SEARCH_ENABLED ?? 'true',
});
