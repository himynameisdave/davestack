# AGENTS.md

Guidance for coding agents working in this repo. This file is the single source of truth.

---

## Part 1 — PROJECT CONTEXT (fill me in)

> This repo is the **davestack** template. Replace this block with a description of **your** app.
> An agent reads this first to understand what it's building.

- **What the app does:** _<one or two sentences — the product in plain language>_
- **Primary user / who it's for:** _<who signs in and why>_
- **Core domain models:** _<the main Prisma models you'll add beyond auth, e.g. Project, Invoice>_
- **Key flows / pages:** _<the handful of screens that matter most>_
- **Anything unusual an agent must know:** _<external services, business rules, gotchas>_

Until this is filled in, treat the app as a generic authenticated SvelteKit starter.

---

## Part 2 — STACK CONVENTIONS

Terse rules transcribed from how this repo actually works. Follow them exactly.

- Comments explain _why_. Put enforceable rules in a check.

### Runtime & tooling

- **Bun only.** No `npm` / `npx` / `yarn`. Use `bun run <script>`, `bun install`, `bunx`.
- **Prefer the Bun runtime over Node** for any script an agent writes or executes (one-off scripts,
  shebangs, child processes, CI steps) — e.g. `#!/usr/bin/env bun` over `#!/usr/bin/env node`. Only
  fall back to Node when Bun genuinely can't do the job (a tool/dependency requires the Node runtime
  specifically, or Bun isn't available in the target environment).
- Scripts live in `package.json`. The real ones: `dev`, `build`, `preview`, `check`, `lint`,
  `lint:fix`, `format`, `format:check`, `test`, `test:e2e`, `test:e2e:ui`, `screenshots`,
  `screenshots:pr`, `db:push`, `db:migrate`, `db:studio`, `db:seed`, `db:reset`.
- **Lint/format uses oxlint + oxfmt-style formatting.** `bun run lint` runs type-aware checks and
  treats warnings, including unused disables, as errors. `bun run format` / `format:check` run
  **`bun fmt`** / `bun fmt --check` — Bun's built-in formatter, which reads `oxfmt.config.ts`
  directly and prints oxfmt-identical output (~5× faster). lint-staged runs `bun fmt` too. It owns
  everything incl. `.svelte`, `.md`, `.json`. Indentation is **spaces** (2), single quotes,
  printWidth 109 (`oxfmt.config.ts`). Never add a `fmt` script to `package.json` — `bun fmt` would
  run it instead of the formatter.
- **Keep the `oxfmt` devDependency.** `oxfmt.config.ts` imports `defineConfig` from it, the shared
  config peer-depends on it, Bun uses its presence to pick oxfmt-style (not Prettier-style) output,
  and editor oxc extensions need its LSP (`bun fmt` has none). Use `bun fmt --doctor` to see how
  Bun reads the config.
- **Format rules come from `@himynameisdave/oxfmt-config`** (spread in `oxfmt.config.ts` — oxfmt has
  no `extends`). Project-local deltas only: `ignorePatterns` for the generated Prisma client and the
  Tailwind v4 `stylesheet` path. Don't restate options the shared config already decides. `oxfmt`
  itself is pinned `^0.74.0` — the shared config's peer floor.
- **Lint rules come from `@himynameisdave/oxlint-config`** (extended in `oxlint.config.ts`).
  Don't re-enable rules the shared config decides; project-local deltas live in
  `oxlint.config.ts`. Explain why each exception exists (rule-pair conflicts,
  Prisma/SvelteKit allowlists, CLI-script console/exit, Playwright-vs-vitest override).

### Claude Code hooks

Some rules are about what the agent _does_, so lint can't see them. For Claude Code, `.claude/settings.json`
wires small Bun scripts from `scripts/hooks/` into the agent loop. Other agents get only the prose rules in
this file, so each rule stays written out here.

- `PreToolUse` on `Bash` — `block-non-bun.ts` rejects `npm` / `npx` / `yarn` (Bun only).
- `PreToolUse` on `Edit|Write` — `block-generated-edits.ts` rejects anything under `src/generated/`.
- `PostToolUse` on `Edit|Write` — `lint-edited-file.ts` runs oxlint on just the edited `.ts` / `.svelte` file
  and hands the findings back, so a lint error shows up right after the edit that caused it. It uses the same
  config as `bun run lint`, which stays the gate.
- Put a hook's logic in `scripts/hooks/rules.ts` with a test beside it, and keep the entrypoint to stdin and
  exit codes. A hook that breaks must fail open (exit 1, never 2): a guardrail must not wedge the agent.
- Hooks are guardrails, not a sandbox. They match the habitual form of a violation, not every way to write it.

### TypeScript — split toolchain (TS 6 for Svelte tooling, TS 7 / tsgo for checking)

- Root `typescript` is pinned to **^6** for one reason: `svelte-kit sync` imports the TypeScript
  **JS compiler API**, which the Go-native TS 7 package no longer ships. Kit declares
  `typescript: "^6.0.0"` as an _optional_ peer and loads it via a bare
  `try { await import('typescript') } catch {}` — a failed import is swallowed, `write_all_types`
  early-returns, and **no `$types.d.ts` is emitted at all**. Kit itself says nothing, but the
  breakage is not silent: `check` then fails with `Cannot find module './$types'` on every route
  (~33 errors) plus knock-on implicit-`any`. Do not bump it early; do not patch kit.
- Checking runs on **TS 7 stable** via official `svelte-check --tsgo-experimental-api`. TS 7 is
  installed under the npm alias `@typescript/native` (`npm:typescript@^7`) so it can sit next to
  the TS 6 `typescript` — that alias name is the one svelte-check looks up first (then
  `@typescript/native-preview`). Don't rename it. Type-aware lint runs Go TS via
  `oxlint-tsgolint` (self-contained, unaffected). vite/vitest transpile with **Rolldown (Oxc)** —
  esbuild is an optional peer of vite 8 and is not installed.
- **`check` goes through `scripts/check.ts`, not `svelte-check` directly.** svelte-check's CLI
  catches every thrown error, prints `svelte-check failed`, and **exits 0** — so a missing TS 7
  alias or a broken tsconfig is green while checking nothing (verified on `svelte-check@4.7.6`;
  upstream master still does this). The wrapper greps stderr for that line and exits 1. Drop the
  wrapper only once upstream exits non-zero from that catch. CI's `typecheck` job runs a
  broken-checker test after the normal check (hides the alias, expects `bun run check` to fail); to run it
  locally: `mv node_modules/@typescript/native /tmp/x && bun run check; echo $?` must print `1`.
- `--tsgo-experimental-api` is marked experimental upstream (may change between minors). Editor
  / LSP tsgo support is not there yet — the VS Code Svelte extension still checks on TS 6. Expected;
  don't "fix" it.
- Nothing invokes the `tsc` **binary**; `svelte-kit sync` does load the TypeScript JS **library**,
  which is the whole reason for the pin.
- **Flipping root `typescript` to 7**, once kit's `peerDependencies.typescript` accepts it: bump
  root `typescript`, drop the dependabot ignore rule and the `@typescript/native` alias, then
  `rm -rf .svelte-kit && bun run check` — a `Cannot find module './$types'` storm means sync
  degraded, so repin to 6 rather than "fixing" the imports. Run the broken-checker test before believing a green run.

### SvelteKit 3

- Kit config lives in `vite.config.ts` as `sveltekit({ ... })` options. There is no `svelte.config.js`.
- Import app code via **`#lib/...`** (the `imports` field in `package.json`), never `$lib` (removed in
  Kit 3). Include the file extension: `#lib/server/db.js`, `#lib/components/ui/button/index.js`.
- `$app/env` (not `$app/environment`), `$app/state` (not `$app/stores`), `refreshAll` (not
  `invalidateAll`).
- The service worker is its own TS project (`src/service-worker/tsconfig.json`); `check` runs a
  second svelte-check pass for it.

### Validation — zod is first-class

- **All** env, form, and action input is validated with zod. Never hand-roll validation.
- Form/action schemas live in `src/lib/schemas/` (e.g. `src/lib/schemas/auth.ts`). Use
  `parseForm(request, schema)` from `#lib/server/form.js` and validate with `parsed.success`.
- Pass `formError(parsed.error)` to `fail()` on validation errors. Pick the fields from `values`
  that the page needs to refill, leaving credentials and tokens out of the response.

### Environment

- Browser-safe env (`PUBLIC_UMAMI_*`) is declared in `src/env.ts` with `defineEnvVars` and imported
  from `$app/env/public`. Never put secrets there.
- Import the derived helpers: `features` (`.google` / `.resend` / `.umami` presence booleans) and
  `isTestMode`. Production hardening lives in `assertProductionReady()` (called from
  `hooks.server.ts` behind `!building`).
- A fresh clone boots with **zero credentials** — env has local-dev defaults. Missing optional
  integrations degrade (e.g. no Google button), never crash.

### Prisma 7

- Schema: `prisma/schema.prisma`, `prisma-client` generator → **`src/generated/prisma`**
  (gitignored). After any schema change run `bunx prisma generate`: `db:push` / `db:migrate` only
  change the database. `dev`, `check`, `build` and `db:seed` generate the client themselves.
- Never edit generated code (`src/generated/`): change `prisma/schema.prisma` instead. Client singleton is
  `src/lib/server/db.ts` (import `prisma` from there).
- Add app models below the `─── App tables ───` marker in the schema.

### Auth — modular Better Auth

- Assembled in `src/lib/server/auth/index.ts`. **One method per file** in `src/lib/server/auth/`:
  `email-password.ts`, `magic-link.ts`, `google.ts` (env-conditional), `passkey.ts`.
- **Removing a method = delete its file + drop its import/reference in `index.ts`** (and the client
  plugin in `src/lib/client/auth.ts` for magic-link/passkey). See the README for each method's steps.
- **Email senders in `src/lib/server/email/` have STABLE signatures** auth depends on:
  `sendVerificationEmail(to, url)`, `sendMagicLinkEmail(to, url)`, `sendResetPasswordEmail(to, url)`.
  Don't change their shape.

### Route groups & guards

- `src/routes/(marketing)/` — **public**, no guard.
- `src/routes/(auth)/` — login/signup/etc; `(auth)/+layout.server.ts` **redirects to `/home` when
  already authed**.
- `src/routes/(app)/` — **server-guarded**; `(app)/+layout.server.ts` redirects logged-out users to
  `/login?next=…`.
- `src/routes/(admin)/admin/` — `+layout.server.ts` throws **404** (not 403) unless
  `locals.user?.isAdmin`, so the area's existence stays hidden.
- Guards are **server-side only** (`+layout.server.ts` / `+page.server.ts`), never client code.

### Extension points

- **Admin dashboard `MODEL_CARDS`** in `src/routes/(admin)/admin/+page.server.ts` — append
  `{ key, label, count: () => prisma.<model>.count() }` to add a stat card. Keep dashboard loads
  read-only and leave mutation controls off the dashboard.
- **Modular auth files** in `src/lib/server/auth/` — add/remove a login method as one file.

### Commits — emoji format (NOT conventional commits)

- `{EMOJI} {short imperative}`, ≤ 72 chars. E.g. `🔐 add passkey management to account page`.
  Multi-line body only for large changes. The commit-msg hook enforces emoji-first.

### Pull requests — never open a second PR

- Asked to rebase, fix, or update an existing PR? Push to **that PR's branch** (force-push with
  `--force-with-lease` after a rebase). **Never** open a new/duplicate PR for work that belongs to an
  existing one.
- If pushing to that branch is blocked, stop and ask — don't route around it with another branch/PR.

### The self-verify loop (run before you call a change done)

```
bun run lint && bun run check && bun run test && bun run test:e2e
```

`test` needs nothing running. `test:e2e` needs only the **Docker daemon**: it runs through
`scripts/test-e2e.ts`, which starts a throwaway `postgres:17` container (random port, tmpfs), runs
Playwright against it (build + preview on `:4173`), and removes the container afterwards. Each run
starts on an empty DB, so global setup does a plain `prisma db push`. **Never add
`--force-reset`** (Prisma blocks it for agents). Always go through `bun run test:e2e` /
`test:e2e:ui`: running `playwright test` directly fails fast by design. In CI (`CI` set) the wrapper
skips Docker and uses the job's fresh `postgres` service container.

### Unit & component tests — Vitest

- `vitest.config.ts` defines two projects: **`server`** (node environment — everything under
  `src/**/*.test.ts`) and **`client`** (`happy-dom` + `resolve.conditions: ['browser']` — only
  `src/**/*.svelte.test.ts`). The split exists because SvelteKit's vite plugin otherwise compiles
  Svelte components for the server runtime, which throws on `mount()` in tests.
- **Component tests are a real, supported option** — not dead scaffolding. Name the file
  `*.svelte.test.ts`, render with `@testing-library/svelte`, assert with `@testing-library/jest-dom`
  matchers (`toHaveValue`, `toBeDisabled`, `toHaveAttribute`, etc. — wired up globally via
  `src/vitest-setup-client.ts`, referenced from the `client` project's `setupFiles`). Reach for one
  when a component has real branching logic (which element renders, prop-driven state, attribute
  passthrough) — not to assert Tailwind class strings, which is brittle and duplicates what e2e
  already covers in a real browser. See `src/lib/components/ui/input/input.svelte.test.ts` for the
  pattern.
- Plain logic (schemas, server utils, email templates) stays a `*.test.ts` in the `server` project —
  no DOM, no rendering, faster.
- **Anything that handles untrusted input gets a property test** with `fast-check` (escaping,
  redirect targets, schemas, form parsing), next to the example tests. Assert a rule that holds for
  every input, not a specific output. Random strings rarely hit the dangerous shapes, so also generate
  from the characters that matter (`<`, `&`, `/`, `\t`, `..`). See `src/lib/safe-next.test.ts`.
  Schemas exported from `src/lib/schemas/` are picked up by `schemas.test.ts` automatically, which
  is one more reason not to define them inline in a route.

### e2e is required

- Add every new page to [the feature map](tests/e2e/feature-map.ts). CI checks page coverage and
  access rules from the map.
- Add or extend Playwright specs for auth flows and page-specific or model-specific behavior.

### e2e fixtures — `tests/e2e/fixtures.ts`

The building blocks every spec composes (see the `davestack-e2e` skill for the full house style):

- `createUser(opts?)` — insert a throwaway verified user (User + credential Account) directly.
- `loginAs(page, { email, password })` — sign the browser in via the real `/api/auth/sign-in/email`.
- `withVirtualAuthenticator(page)` — attach a CDP WebAuthn virtual authenticator for passkey specs
  (Chromium only).
- `getLatestEmail(request, to)` / `extractLink(email)` / `clearMailbox(request)` — poll the in-memory
  test mailbox for verification / magic-link tokens (`TEST_MODE` only).

### PR screenshots — visual changes only

- `bun run screenshots` runs the `screenshots` Playwright project (`tests/e2e/screenshots.spec.ts`)
  through the same Docker wrapper as e2e. It walks the feature map, signs in as the seeded user /
  admin where the page needs it, and saves each page at desktop and mobile (`Pixel 7`, so it stays
  on Chromium) in light and dark to the gitignored `screenshots/` folder. `test:e2e` skips it:
  without a `--project` arg, `scripts/test-e2e.ts` runs only `chromium`.
- Before opening a PR that changes how a page looks, **read your own screenshots** of the touched
  pages and fix what's broken before a reviewer sees it.
- `bun run screenshots:pr <paths…>` uploads those captures to the orphan **`pr-screenshots`**
  branch and prints the `## Screenshots` table for the PR body. Never commit screenshots to a PR
  branch: after a squash merge they'd live in `main`, and every template copy would inherit them.
- New pages get screenshots for free once they're in the feature map.

### Slash commands

- `/new-model` — scaffold a Prisma model end-to-end (schema → migration → admin card → e2e).
- `/new-route` — scaffold a route in the right group and add a feature map entry.
- `/ship` — pre-PR flow: self-verify loop → confirm e2e exists → screenshots (visual changes) →
  emoji commit → `gh pr create`.
