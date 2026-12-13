/**
 * Stdin/exit-code plumbing shared by the Claude Code hook entrypoints.
 *
 * Contract (https://code.claude.com/docs/en/hooks): the hook gets the tool call as JSON on stdin.
 * Exit 0 lets it through, exit 2 blocks (PreToolUse) or hands stderr to Claude (PostToolUse), and any
 * other non-zero code is a non-blocking error only the user sees.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { z } from 'zod';

/** Repo root, derived from this file's location so a `cd` by the agent can't move it. */
export const PROJECT_ROOT = resolve(import.meta.dir, '..', '..');

export const bashHookInput = z.object({ tool_input: z.object({ command: z.string() }) });
export const fileHookInput = z.object({ tool_input: z.object({ file_path: z.string() }) });

/** Exit code that blocks a PreToolUse call, or sends stderr to Claude after a PostToolUse one. */
const EXIT_FEEDBACK_TO_CLAUDE = 2;
/** Exit code for "the hook itself is broken": shown to the user, never blocks the agent. */
const EXIT_HOOK_ERROR = 1;

/** Tell Claude why, via stderr, and exit with the feedback code. */
export function feedbackToClaude(message: string): never {
  console.error(message);
  process.exit(EXIT_FEEDBACK_TO_CLAUDE);
}

/** Report a hook malfunction without blocking the agent: a broken guardrail must fail open. */
export function hookError(message: string): never {
  console.error(`davestack hook: ${message}`);
  process.exit(EXIT_HOOK_ERROR);
}

/** Read and validate the hook's stdin payload. Unparseable input fails open via `hookError`. */
export function readHookInput<Schema extends z.ZodType>(schema: Schema): z.infer<Schema> {
  let payload: unknown;
  try {
    payload = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return hookError('stdin was not valid JSON');
  }
  const parsed = schema.safeParse(payload);
  return parsed.success ? parsed.data : hookError(`unexpected hook input: ${z.prettifyError(parsed.error)}`);
}
