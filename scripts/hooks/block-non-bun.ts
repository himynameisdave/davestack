#!/usr/bin/env bun
/** PreToolUse on Bash: block `npm` / `npx` / `yarn` (AGENTS.md: "Bun only"). */
import { bashHookInput, feedbackToClaude, readHookInput } from './io.ts';
import { findBannedPackageManager } from './rules.ts';

const { tool_input: toolInput } = readHookInput(bashHookInput);
const banned = findBannedPackageManager(toolInput.command);

if (banned !== undefined) {
  feedbackToClaude(`Bun only: use \`bun\` / \`bunx\`, not \`${banned}\`.`);
}
