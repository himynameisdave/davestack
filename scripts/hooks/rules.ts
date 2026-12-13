/**
 * Pure rule logic for the Claude Code hooks in `.claude/settings.json`. The entrypoints next to
 * this file only do I/O (stdin, exit codes), so everything worth testing lives here.
 *
 * These hooks are guardrails for an agent that wandered off a rule, not a sandbox: they catch the
 * habitual form of a violation, and a determined bypass (`"$(npm ...)"`, `eval`) is out of scope.
 */
import { isAbsolute, relative, resolve, sep } from 'node:path';

const BANNED_PACKAGE_MANAGERS: ReadonlySet<string> = new Set(['npm', 'npx', 'yarn']);

// Words that can precede the real command without being it: `if npm ...; then npm ...; fi`.
const SHELL_KEYWORDS: ReadonlySet<string> = new Set([
  'if',
  'then',
  'elif',
  'else',
  'while',
  'until',
  'do',
  '!',
]);

// Programs that run their trailing argv: `sudo npm i`, `time npm i`, `timeout 30 npm i`.
// `command` is deliberately absent so `command -v npm` (an existence check) stays allowed.
const COMMAND_WRAPPERS: ReadonlySet<string> = new Set([
  'env',
  'exec',
  'nice',
  'nohup',
  'sudo',
  'time',
  'timeout',
  'xargs',
]);

const SHELLS: ReadonlySet<string> = new Set(['bash', 'dash', 'sh', 'zsh']);

const ASSIGNMENT = /^[A-Za-z_]\w*=/u;
// Wrapper arguments to step over: `-n`, `FOO=1`, `30`, `10s`.
const WRAPPER_ARGUMENT = /^(?:-|[A-Za-z_]\w*=|\d+(?:\.\d+)?[dhms]?$)/u;
// `-c`, or bundled flags such as `-lc`, `-ec`.
const SHELL_COMMAND_FLAG = /^-[A-Za-z]*c[A-Za-z]*$/u;

// One alternative per lexical shape. Quoted strings are kept whole so an operator or package manager
// name inside a commit message or `grep` pattern is never mistaken for a command. A `#` that starts a
// word comments out the rest of its line, so it must match before `bare` and swallow any quotes there.
const TOKEN =
  /(?<single>'[^']*'?)|(?<double>"(?:\\.|[^"\\])*"?)|(?<escaped>\\.)|(?<operator>[;&|()`\n])|(?<space>[^\S\n]+)|(?<comment>(?<=^|(?<!\\)[\s;&|()`])#[^\n]*)|(?<bare>[^\s'"\\;&|()`]+)/gsu;

// A heredoc body is data (`git commit -m "$(cat <<'EOF' ... EOF)"` is the usual way an agent writes a
// message), so drop it before tokenizing: a body line starting with `npm`, or a stray quote in it, must
// not read as a command or unbalance the quotes. `rest` is whatever follows the tag on the same line.
const HEREDOC =
  /<<-?[\t ]*(?<quote>['"]?)(?<tag>[A-Za-z_]\w*)\k<quote>(?<rest>[^\n]*)\n.*?\n[\t ]*\k<tag>[\t ]*(?=\n|$)/gsu;

// The named groups of TOKEN. Only the alternative that matched is a string; the typings say otherwise.
type TokenGroups = Partial<Record<'single' | 'double' | 'escaped' | 'operator' | 'bare', string>>;

// Subshell/command-substitution depth to follow through `bash -c '...'` before giving up.
const MAX_SHELL_NESTING = 3;

/** Split a shell command line into simple commands, each as its list of unquoted words. */
export function splitSimpleCommands(input: string): string[][] {
  const commands: string[][] = [];
  let words: string[] = [];
  let word: string | undefined;

  const endWord = (): void => {
    if (word !== undefined) {
      words.push(word);
      word = undefined;
    }
  };
  const endCommand = (): void => {
    endWord();
    if (words.length > 0) {
      commands.push(words);
      words = [];
    }
  };

  for (const { groups } of input.replaceAll(HEREDOC, '$<rest>').matchAll(TOKEN)) {
    const matched: TokenGroups = groups ?? {};
    const { single, double, escaped, operator, bare } = matched;
    if (operator !== undefined) {
      endCommand();
    } else if (escaped === '\\\n') {
      // A backslash-newline continues the line, so it separates words and nothing else.
      endWord();
    } else if (single !== undefined) {
      word = `${word ?? ''}${single.slice(1, single.length > 1 && single.endsWith("'") ? -1 : undefined)}`;
    } else if (double !== undefined) {
      const body = double.slice(1, double.length > 1 && double.endsWith('"') ? -1 : undefined);
      word = `${word ?? ''}${body.replaceAll(/\\(?<char>.)/gsu, '$<char>')}`;
    } else if (escaped !== undefined) {
      word = `${word ?? ''}${escaped.slice(1)}`;
    } else if (bare === undefined) {
      endWord();
    } else {
      word = `${word ?? ''}${bare}`;
    }
  }
  endCommand();
  return commands;
}

function programName(word: string): string {
  return word.split('/').at(-1) ?? word;
}

/** Index of the word that actually names the program, after keywords, assignments and wrappers. */
function programIndex(words: readonly string[]): number {
  let index = 0;
  while (index < words.length) {
    const word = words[index] ?? '';
    if (SHELL_KEYWORDS.has(word) || ASSIGNMENT.test(word)) {
      index += 1;
    } else if (COMMAND_WRAPPERS.has(programName(word))) {
      index += 1;
      while (index < words.length && WRAPPER_ARGUMENT.test(words[index] ?? '')) {
        index += 1;
      }
    } else {
      break;
    }
  }
  return index;
}

/**
 * The banned package manager (`npm`, `npx` or `yarn`) a shell command would run, if any.
 *
 * Only the program position counts: `git commit -m "no npm"`, `grep yarn bun.lock` and
 * `command -v npm` mention the name without running it and pass.
 */
export function findBannedPackageManager(command: string, nesting = 0): string | undefined {
  for (const words of splitSimpleCommands(command)) {
    const start = programIndex(words);
    const program = programName(words[start] ?? '');
    if (BANNED_PACKAGE_MANAGERS.has(program)) {
      return program;
    }
    if (SHELLS.has(program) && nesting < MAX_SHELL_NESTING) {
      const args = words.slice(start + 1);
      const flagIndex = args.findIndex((arg) => SHELL_COMMAND_FLAG.test(arg));
      const script = flagIndex === -1 ? undefined : args.at(flagIndex + 1);
      const nested = script === undefined ? undefined : findBannedPackageManager(script, nesting + 1);
      if (nested !== undefined) {
        return nested;
      }
    }
  }
  return undefined;
}

/** Path of `file` relative to `root`, or undefined when it points outside the project. */
export function projectRelativePath(file: string, root: string): string | undefined {
  const relativePath = relative(root, resolve(root, file));
  // `isAbsolute` catches a different drive on Windows, where `relative` can't express the path.
  const outside = relativePath.split(sep)[0] === '..' || isAbsolute(relativePath);
  return relativePath === '' || outside ? undefined : relativePath;
}

/** True for anything under `src/generated/`, the Prisma client output (`prisma generate`). */
export function isGeneratedPath(file: string, root: string): boolean {
  const [first, second] = projectRelativePath(file, root)?.split(sep) ?? [];
  return first === 'src' && second === 'generated';
}

/** True for project files the fast lint hook covers: `.ts` (incl. `.svelte.ts`) and `.svelte`. */
export function isLintTarget(file: string, root: string): boolean {
  return projectRelativePath(file, root) !== undefined && /\.(?:svelte|ts)$/u.test(file);
}

export type LintRun =
  | { kind: 'clean' }
  // The file is excluded by `ignorePatterns`, so there is nothing to report.
  | { kind: 'ignored' }
  | { kind: 'findings'; report: string }
  // oxlint itself failed (bad config, crash), which says nothing about the code.
  | { kind: 'broken'; output: string };

// `path:line:col: error|warning ...`, oxlint's default one-line-per-diagnostic format.
const DIAGNOSTIC_LINE = /^.+:\d+:\d+: (?:error|warning)\b/mu;
const NO_FILES_FOUND = 'No files found to lint';
const MAX_REPORT_LINES = 40;

/**
 * Classify an oxlint run. oxlint exits 1 both for lint findings and for failures such as an
 * unloadable config, so the exit code alone can't tell them apart: look for diagnostic lines.
 */
export function classifyLintRun(status: number | null, output: string): LintRun {
  if (status === 0) {
    return { kind: 'clean' };
  }
  if (DIAGNOSTIC_LINE.test(output)) {
    const lines = output.trim().split('\n');
    const shown = lines.slice(0, MAX_REPORT_LINES);
    const omitted = lines.length - shown.length;
    return {
      kind: 'findings',
      report: omitted > 0 ? `${shown.join('\n')}\n... ${omitted} more lines` : shown.join('\n'),
    };
  }
  if (output.includes(NO_FILES_FOUND)) {
    return { kind: 'ignored' };
  }
  return { kind: 'broken', output: output.trim() };
}
