#!/usr/bin/env node
/**
 * Installs the repository git hooks, which belong to the IP estate overlay.
 * A public-only clone carries no `.githooks/` files, so it reports that the
 * estate is not provisioned instead of pointing core.hooksPath at an absent dir.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hooksDir = join(repoRoot, '.githooks');
const requiredHooks = ['pre-commit', 'pre-push'];

const missing = requiredHooks.filter((name) => !existsSync(join(hooksDir, name)));
if (missing.length > 0) {
  console.error(
    'estate not provisioned - bootstrap per AGENTS.md (clone the estate into .gates/estate-cache, then node .gates/estate-cache/scripts/round/git-preflight.mjs --provision)',
  );
  process.exit(1);
}

execFileSync('git', ['config', 'core.hooksPath', '.githooks'], {
  cwd: repoRoot,
  stdio: 'inherit',
});
console.log('hooks installed: core.hooksPath=.githooks');
