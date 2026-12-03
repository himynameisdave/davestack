/**
 * Runs each hook entrypoint the way Claude Code does (JSON on stdin) and checks the exit-code contract.
 * The rules themselves are covered in rules.test.ts; this guards the plumbing between them.
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const HOOKS_DIR = import.meta.dirname;
const PROJECT_ROOT = join(HOOKS_DIR, '..', '..');

const EXIT_ALLOWED = 0;
const EXIT_HOOK_ERROR = 1;
const EXIT_FEEDBACK_TO_CLAUDE = 2;

/** A hook that lets the call through: exit 0 and nothing said. */
const ALLOWED = { status: EXIT_ALLOWED, stderr: '' };

function runHook(script: string, stdin: string): { status: number | null; stderr: string } {
  // oxlint-disable-next-line bun/prefer-bun-spawn -- vitest runs on Node, where the Bun global doesn't exist
  const run = spawnSync('bun', [join(HOOKS_DIR, script)], { input: stdin, encoding: 'utf8' });
  return { status: run.status, stderr: run.stderr };
}

const bashRun = (command: string): ReturnType<typeof runHook> =>
  runHook('block-non-bun.ts', JSON.stringify({ tool_name: 'Bash', tool_input: { command } }));

// `cwd` is deliberately somewhere else: hooks must not depend on it.
const fileRun = (script: string, file: string): ReturnType<typeof runHook> =>
  runHook(script, JSON.stringify({ tool_name: 'Edit', cwd: '/tmp', tool_input: { file_path: file } }));

describe('block-non-bun', () => {
  it('blocks npm and tells Claude what to use instead', () => {
    const { status, stderr } = bashRun('cd x && npm install');
    expect(status).toBe(EXIT_FEEDBACK_TO_CLAUDE);
    expect(stderr).toBe('Bun only: use `bun` / `bunx`, not `npm`.\n');
  });

  it('lets bun commands through silently', () => {
    expect(bashRun('bun run lint')).toStrictEqual(ALLOWED);
  });

  it('fails open on input it does not understand instead of blocking every Bash call', () => {
    expect(runHook('block-non-bun.ts', 'not json').status).toBe(EXIT_HOOK_ERROR);
    expect(runHook('block-non-bun.ts', '{"tool_input":{}}').status).toBe(EXIT_HOOK_ERROR);
  });
});

describe('block-generated-edits', () => {
  it('blocks edits under src/generated and points at the Prisma schema', () => {
    const { status, stderr } = fileRun('block-generated-edits.ts', join(PROJECT_ROOT, 'src/generated/prisma/client.ts'));
    expect(status).toBe(EXIT_FEEDBACK_TO_CLAUDE);
    expect(stderr).toContain('prisma/schema.prisma');
  });

  it('allows the schema itself', () => {
    expect(fileRun('block-generated-edits.ts', join(PROJECT_ROOT, 'prisma/schema.prisma'))).toStrictEqual(ALLOWED);
  });
});

describe('lint-edited-file', () => {
  it('skips files that are not .ts or .svelte', () => {
    expect(fileRun('lint-edited-file.ts', join(PROJECT_ROOT, 'README.md'))).toStrictEqual(ALLOWED);
  });

  it('stays silent for a file that lints clean', () => {
    expect(fileRun('lint-edited-file.ts', join(HOOKS_DIR, 'rules.ts'))).toStrictEqual(ALLOWED);
  });
});
