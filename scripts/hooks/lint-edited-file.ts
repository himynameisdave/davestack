#!/usr/bin/env bun
/**
 * PostToolUse on Edit|Write: lint the one file just edited and hand any problems straight back to the
 * agent, so it sees an error right after the edit that caused it instead of all at once in `bun run lint`.
 *
 * Same config and flags as `bun run lint`, scoped to one file, except oxlint finds the nearest tsconfig
 * itself. Type-aware rules come from the shared config (`options.typeAware`), so they run here too, and
 * a single file takes a fraction of a second.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { feedbackToClaude, fileHookInput, hookError, PROJECT_ROOT, readHookInput } from './io.ts';
import { classifyLintRun, isLintTarget, projectRelativePath } from './rules.ts';

const { tool_input: toolInput } = readHookInput(fileHookInput);
const relativePath = projectRelativePath(toolInput.file_path, PROJECT_ROOT);

if (relativePath === undefined || !isLintTarget(toolInput.file_path, PROJECT_ROOT)) {
  process.exit(0);
}

const oxlint = join(PROJECT_ROOT, 'node_modules', '.bin', 'oxlint');
if (!existsSync(oxlint)) {
  hookError('oxlint is not installed: run `bun install`');
}

let run: ReturnType<typeof Bun.spawnSync>;
try {
  run = Bun.spawnSync(
    [
      oxlint,
      '-c',
      'oxlint.config.ts',
      '--deny-warnings',
      '--report-unused-disable-directives',
      relativePath,
    ],
    // NO_COLOR keeps ANSI escapes out of the text Claude reads.
    { cwd: PROJECT_ROOT, env: { ...process.env, NO_COLOR: '1' } },
  );
} catch (error) {
  hookError(`could not run oxlint: ${String(error)}`);
}

const result = classifyLintRun(run.exitCode, `${run.stdout.toString()}${run.stderr.toString()}`);
if (result.kind === 'findings') {
  feedbackToClaude(`oxlint found problems in ${relativePath}:\n${result.report}`);
}
if (result.kind === 'broken') {
  hookError(`oxlint failed on ${relativePath}:\n${result.output}`);
}
