import { describe, expect, it } from 'vitest';

import {
  classifyLintRun,
  findBannedPackageManager,
  isGeneratedPath,
  isLintTarget,
  projectRelativePath,
  splitSimpleCommands,
} from './rules.ts';

describe(splitSimpleCommands, () => {
  it('splits on shell operators and newlines', () => {
    expect(splitSimpleCommands('cd web && bun i | tee log; echo done\nls')).toStrictEqual([
      ['cd', 'web'],
      ['bun', 'i'],
      ['tee', 'log'],
      ['echo', 'done'],
      ['ls'],
    ]);
  });

  it('keeps quoted text together and strips the quotes', () => {
    expect(splitSimpleCommands(`git commit -m "a && npm i" --author='x; y'`)).toStrictEqual([
      ['git', 'commit', '-m', 'a && npm i', '--author=x; y'],
    ]);
  });

  it('treats a newline after trailing whitespace as a command separator', () => {
    expect(splitSimpleCommands('echo a \t \n  \n bun x')).toStrictEqual([
      ['echo', 'a'],
      ['bun', 'x'],
    ]);
  });

  it('drops heredoc bodies but keeps the commands around them', () => {
    expect(splitSimpleCommands('cat <<EOF\nnpm i\nsay "hi\nEOF\nbun x')).toStrictEqual([['cat'], ['bun', 'x']]);
    expect(splitSimpleCommands(`git commit -m "$(cat <<'EOF'\nyarn\nEOF\n)"`)).toStrictEqual([
      ['git', 'commit', '-m', '$(cat \n)'],
    ]);
  });
});

describe(findBannedPackageManager, () => {
  it.each([
    ['npm install', 'npm'],
    ['npx prisma generate', 'npx'],
    ['yarn add zod', 'yarn'],
    ['cd web && npm run build', 'npm'],
    ['bun run lint; npx vitest', 'npx'],
    ['bun x | yarn', 'yarn'],
    ['FOO=1 BAR=2 npm test', 'npm'],
    ['sudo npm i -g x', 'npm'],
    ['sudo -E env CI=1 yarn', 'yarn'],
    ['timeout 30 npx vitest', 'npx'],
    ['time npm ci', 'npm'],
    ['xargs -n1 npm view', 'npm'],
    ['/usr/local/bin/npm ls', 'npm'],
    ['./node_modules/.bin/npx foo', 'npx'],
    ['if true; then npm i; fi', 'npm'],
    ['while sleep 1; do yarn; done', 'yarn'],
    ['v=$(npm view foo version)', 'npm'],
    ['echo `npx foo`', 'npx'],
    ['(cd web && npm i)', 'npm'],
    ['bash -c "npm ci"', 'npm'],
    ["sh -lc 'echo hi; npx foo'", 'npx'],
    ['bash -c "sh -c \'yarn\'"', 'yarn'],
    ['cat <<EOF\nhi\nEOF\nnpm i', 'npm'],
    ['echo a \nnpm i', 'npm'],
    ['bun run lint # previously: npm ci && yarn test\nnpm i', 'npm'],
    ["echo hi # don't\nnpm i", 'npm'],
    [String.raw`echo a\ #b; npm i`, 'npm'],
    ['echo a#b; npm i', 'npm'],
  ])('blocks %j', (command, banned) => {
    expect(findBannedPackageManager(command)).toBe(banned);
  });

  it.each([
    'bun install',
    'bunx prisma generate',
    'bun run lint && bun run check',
    'bun run npm-run-all',
    'git commit -m "no npm or yarn here"',
    "git commit -m 'npx is out'",
    'grep -n npm package.json',
    'grep "yarn" bun.lock | head',
    'ls node_modules/.bin | grep npm',
    'command -v npm',
    'which npx',
    'echo "a && npm i"',
    "echo 'x; yarn add y'",
    'echo npm > notes.txt',
    'bash script.sh',
    'bash npm',
    'sudo apt-get install -y graphviz',
    'bun run lint # previously: npm ci && yarn test',
    '# npm i',
    'git commit -m "$(cat <<\'EOF\'\nnpm is banned, say "bun"\nyarn too\nEOF\n)"',
    '',
  ])('allows %j', (command) => {
    expect(findBannedPackageManager(command)).toBeUndefined();
  });

  it('stops following nested shells after a few levels', () => {
    expect(findBannedPackageManager(String.raw`bash -c "bash -c \"bash -c \\\"bash -c npm\\\"\""`)).toBeUndefined();
  });
});

describe('path rules', () => {
  const root = '/repo';

  it.each([
    ['/repo/src/generated/prisma/client.ts', true],
    ['/repo/src/generated/x', true],
    ['src/generated/prisma/client.ts', true],
    ['/repo/src/lib/generated.ts', false],
    ['/repo/src/generatedfoo/x.ts', false],
    ['/repo/prisma/schema.prisma', false],
    ['/repo/generated/x.ts', false],
    ['/elsewhere/src/generated/x.ts', false],
  ])('isGeneratedPath(%s) is %s', (file, expected) => {
    expect(isGeneratedPath(file, root)).toBe(expected);
  });

  it('resolves `..` segments before checking, so traversal cannot dodge the guard', () => {
    expect(isGeneratedPath('/repo/src/lib/../generated/x.ts', root)).toBe(true);
  });

  it.each([
    ['/repo/src/lib/a.ts', true],
    ['/repo/src/lib/a.svelte', true],
    ['/repo/src/lib/state.svelte.ts', true],
    ['/repo/src/lib/a.d.ts', true],
    ['scripts/check.ts', true],
    ['/repo/README.md', false],
    ['/repo/package.json', false],
    ['/repo/src/lib/a.js', false],
    ['/repo/src/lib/a.tsx', false],
    ['/etc/outside.ts', false],
    ['/repo/../outside.ts', false],
    ['/repo', false],
  ])('isLintTarget(%s) is %s', (file, expected) => {
    expect(isLintTarget(file, root)).toBe(expected);
  });

  it('projectRelativePath keeps names that merely start with two dots', () => {
    expect(projectRelativePath('/repo/..hidden/a.ts', root)).toBe('..hidden/a.ts');
    expect(projectRelativePath('/repo/../a.ts', root)).toBeUndefined();
  });
});

describe(classifyLintRun, () => {
  const finding =
    'src/lib/a.ts:1:1: error eslint(no-debugger): `debugger` statement is not allowed help: Remove the debugger statement';

  it('treats exit 0 as clean', () => {
    expect(classifyLintRun(0, '')).toStrictEqual({ kind: 'clean' });
  });

  it('reports diagnostics, including warnings, as findings', () => {
    expect(classifyLintRun(1, `${finding}\n`)).toStrictEqual({ kind: 'findings', report: finding });
    expect(classifyLintRun(1, 'src/a.svelte:2:3: warning eslint(no-console): Unexpected console statement.')).toMatchObject({
      kind: 'findings',
    });
  });

  it('reports diagnostics for a path containing spaces', () => {
    const output = 'src/lib/My Component.svelte:1:1: error eslint(no-debugger): Unexpected debugger';
    expect(classifyLintRun(1, output)).toStrictEqual({ kind: 'findings', report: output });
  });

  it('caps a long report', () => {
    const result = classifyLintRun(1, Array.from({ length: 100 }, () => finding).join('\n'));
    expect(result).toMatchObject({ kind: 'findings' });
    expect(result.kind === 'findings' && result.report.split('\n')).toHaveLength(41);
    expect(result.kind === 'findings' && result.report).toMatch(/\.\.\. 60 more lines$/u);
  });

  it('ignores files excluded by ignorePatterns', () => {
    expect(classifyLintRun(1, 'No files found to lint. Please check your paths and ignore patterns.\n')).toStrictEqual({
      kind: 'ignored',
    });
  });

  it('does not blame the code when oxlint itself fails', () => {
    const output = 'Failed to parse oxlint configuration file.\n\n  x Failed to load config: /repo/oxlint.config.ts\n';
    expect(classifyLintRun(1, output)).toStrictEqual({ kind: 'broken', output: output.trim() });
    expect(classifyLintRun(null, '')).toStrictEqual({ kind: 'broken', output: '' });
  });
});
