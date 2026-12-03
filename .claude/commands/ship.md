---
description: Pre-PR flow — self-verify loop, confirm e2e coverage, emoji commit, open a PR
---

Take the current change from "written" to "PR opened". Work through these steps in order; stop and
fix if any gate fails.

## 1. Self-verify loop (all must pass)

```
bun run lint && bun run check && bun run test && bun run test:e2e
```

`test:e2e` needs the Docker daemon (it starts and removes its own throwaway Postgres). If anything fails, fix it — do not open a PR
on red.

## 2. Confirm e2e coverage

- If this change **touches auth or adds/changes a route or model**, there must be a Playwright spec
  under `tests/e2e/` exercising it. If there isn't, add one before shipping (see `/new-route`,
  `/new-model`, and the `davestack-e2e` skill). This is a hard rule for auth-affecting and route-
  adding changes.
- Docs-only or pure-refactor changes with no route/auth surface are exempt.

## 3. Screenshots — visual changes only

Skip this step unless the change alters what a page looks like (`.svelte` markup, styles, layout,
copy). Logic-, test- or docs-only changes get no screenshots.

1. `bun run screenshots` — captures every page in `tests/e2e/feature-map.ts` at desktop and mobile
   (Pixel 7), light and dark, into the gitignored `screenshots/` folder (Docker needed, like e2e).
2. **Look at them yourself before going further.** Read the PNGs for the pages the change touched
   (`screenshots/<page>--<desktop|mobile>--<light|dark>.png`; `/` is `index`). Check for broken or
   overflowing layout, unreadable dark-mode contrast, clipped text, missing content. Fix what you
   find and re-run — the reviewer should not be the one to catch it.
3. After the branch is pushed, `bun run screenshots:pr <path> [<path> …]` with the touched
   feature-map paths (e.g. `/account /home`). It uploads those captures to the orphan
   `pr-screenshots` branch (never the PR branch) and prints a `## Screenshots` table of links
   pinned to that commit. Put the table in the PR body's `## Screenshots` section.

## 4. Commit — emoji format (NOT conventional commits)

- `{EMOJI} {short imperative}`, ≤ 72 chars. E.g. `🔐 add passkey management to account page`.
- Emoji-first is the enforced convention — do **not** use conventional-commit prefixes
  (`feat:`/`fix:`). A commit-msg hook rejects them.
- If not already on a feature branch, create one first (don't commit straight to `main`).

## 5. Open the PR

```
gh pr create --fill
```

- Fill in the PR template checklist if the repo has one (e2e spec, migration, `.env.example`, admin
  card as applicable).
- Visual change: paste the step 3 table under `## Screenshots`. Otherwise delete that section.
- Do **not** push if the self-verify loop didn't pass.
