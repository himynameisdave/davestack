#!/usr/bin/env bun
/**
 * `bun run screenshots:pr /account /home` — upload the captures from `bun run screenshots` for the
 * given feature-map paths and print a `## Screenshots` markdown table for the PR body.
 *
 * Images go to an orphan `pr-screenshots` branch, never to the PR branch, so `main` stays free of
 * PNGs after a squash merge (and "Use this template" copies, which take only the default branch,
 * don't inherit them). Each upload is one commit on top of that branch, built with plumbing
 * against a temporary index, so the working tree and the current branch are never touched. Links
 * pin that commit's SHA: they keep working after the PR branch is deleted, and a re-upload for
 * the same PR doesn't change what an older PR description shows.
 *
 * Links use github.com `blob/<sha>/<file>?raw=true` rather than raw.githubusercontent.com, so
 * they render for signed-in viewers of private repos too.
 *
 * `--all` uploads every page in the feature map.
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FEATURES } from '../tests/e2e/feature-map';
import { COLOR_SCHEMES, SCREENSHOTS_DIR, VIEWPORTS, screenshotFile } from '../tests/e2e/screenshot-names';

const BRANCH = 'pr-screenshots';
const REMOTE = 'origin';
const PUSH_ATTEMPTS = 3;

function fail(message: string): never {
  console.error(`✗ screenshots:pr: ${message}`);
  process.exit(1);
}

function git(args: readonly string[], env?: Readonly<Record<string, string>>): string {
  const result = Bun.spawnSync(['git', ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, ...env },
  });
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(' ')} failed:\n${result.stderr.toString()}`);
  }
  return result.stdout.toString().trim();
}

const args = process.argv.slice(2);
const known = new Set<string>(FEATURES.map(({ path }) => path));
const paths = args.includes('--all') ? [...known] : args;
if (paths.length === 0) {
  fail('pass the feature-map paths the change touched (e.g. `/account /home`), or `--all`.');
}
const unknown = paths.filter((path) => !known.has(path));
if (unknown.length > 0) {
  fail(`not in tests/e2e/feature-map.ts: ${unknown.join(', ')}`);
}

const names = paths.flatMap((path) =>
  VIEWPORTS.flatMap((viewport) =>
    COLOR_SCHEMES.map((colorScheme) => ({
      path,
      viewport,
      colorScheme,
      name: screenshotFile(path as `/${string}`, viewport, colorScheme),
    })),
  ),
);
const missing = names.filter(({ name }) => !existsSync(join(SCREENSHOTS_DIR, name)));
if (missing.length > 0) {
  fail(`missing ${missing.map(({ name }) => name).join(', ')} — run \`bun run screenshots\` first.`);
}

const headBranch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
if (headBranch === 'HEAD') {
  fail('HEAD is detached; check out the PR branch so the images get a folder named after it.');
}

// owner/repo from the remote URL: https://github.com/o/r(.git), git@github.com:o/r.git, or a proxy
// URL whose path ends in /o/r.
const repoSlug = /(?<slug>[^/:]+\/[^/]+?)(?:\.git)?\/?$/u.exec(git(['remote', 'get-url', REMOTE]))?.groups
  ?.slug;
if (!repoSlug) {
  fail(`could not read owner/repo from the ${REMOTE} remote URL.`);
}

// Write each image into the object store once; every push attempt reuses the blobs.
const files = names.map(({ path, viewport, colorScheme, name }) => ({
  path,
  viewport,
  colorScheme,
  dest: `${headBranch}/${name}`,
  sha: git(['hash-object', '-w', join(SCREENSHOTS_DIR, name)]),
}));

function commitOnto(parent: string | undefined): string {
  const indexDir = mkdtempSync(join(tmpdir(), 'pr-screenshots-'));
  const env = { GIT_INDEX_FILE: join(indexDir, 'index') };
  try {
    if (parent) {
      git(['read-tree', parent], env);
    }
    for (const { sha, dest } of files) {
      git(['update-index', '--add', '--cacheinfo', `100644,${sha},${dest}`], env);
    }
    const tree = git(['write-tree'], env);
    if (parent && git(['rev-parse', `${parent}^{tree}`]) === tree) {
      // Same images as last time: reuse that commit instead of pushing an empty one.
      return parent;
    }
    const message = `📸 ${headBranch}: ${paths.join(' ')}`;
    return git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message]);
  } finally {
    rmSync(indexDir, { recursive: true, force: true });
  }
}

function remoteTip(): string | undefined {
  const [sha] = git(['ls-remote', '--heads', REMOTE, BRANCH]).split(/\s/u);
  if (!sha) {
    return undefined;
  }
  git(['fetch', '--quiet', '--no-tags', REMOTE, `refs/heads/${BRANCH}`]);
  return sha;
}

let commit: string | undefined;
// Retry only when someone else pushed to the branch between our fetch and push.
// oxlint-disable eslint/no-await-in-loop -- each attempt must see the previous one's result
for (let attempt = 1; attempt <= PUSH_ATTEMPTS && !commit; attempt++) {
  const parent = remoteTip();
  const candidate = commitOnto(parent);
  try {
    if (candidate !== parent) {
      git(['push', '--quiet', REMOTE, `${candidate}:refs/heads/${BRANCH}`]);
    }
    commit = candidate;
  } catch (error) {
    if (attempt === PUSH_ATTEMPTS) {
      throw error;
    }
    await Bun.sleep(1000 * attempt);
  }
}
// oxlint-enable eslint/no-await-in-loop

const url = (dest: string) =>
  `https://github.com/${repoSlug}/blob/${commit}/${dest
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')}?raw=true`;

const columns = VIEWPORTS.flatMap((viewport) =>
  COLOR_SCHEMES.map((colorScheme) => ({ viewport, colorScheme })),
);
const title = (word: string) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`;

const rows = paths.map((path) => {
  const cells = columns.map(({ viewport, colorScheme }) => {
    const file = files.find(
      (entry) => entry.path === path && entry.viewport === viewport && entry.colorScheme === colorScheme,
    );
    return file ? `![${path} ${viewport} ${colorScheme}](${url(file.dest)})` : '';
  });
  return `| \`${path}\` | ${cells.join(' | ')} |`;
});

console.log(
  [
    '## Screenshots',
    '',
    `| Page | ${columns.map(({ viewport, colorScheme }) => `${title(viewport)} · ${colorScheme}`).join(' | ')} |`,
    `| --- | ${columns.map(() => '---').join(' | ')} |`,
    ...rows,
  ].join('\n'),
);
