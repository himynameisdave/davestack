import { join } from 'node:path';

import { devices, expect, test } from '@playwright/test';

import { FEATURES } from './feature-map';
import { loginAs } from './fixtures';
import { COLOR_SCHEMES, SCREENSHOTS_DIR, VIEWPORTS, type Viewport, screenshotFile } from './screenshot-names';
import { SEED_PASSWORD, SEED_USERS } from './seed-users';

// Captures every feature-map page at each viewport × color scheme into screenshots/, for the agent
// to look over and for the PR's ## Screenshots table. Run with `bun run screenshots`; the
// default e2e run skips this project.

// A describe-level use() can't switch the browser type. Both devices are Chromium anyway (Pixel 7
// rather than an iPhone for that reason), so drop the key.
function chromiumDevice(name: string) {
  const { defaultBrowserType, ...device } = devices[name] ?? {};
  if (defaultBrowserType !== 'chromium') {
    throw new Error(`Screenshot device "${name}" must run on Chromium.`);
  }
  return device;
}

const DEVICES: Record<Viewport, ReturnType<typeof chromiumDevice>> = {
  desktop: chromiumDevice('Desktop Chrome'),
  mobile: chromiumDevice('Pixel 7'),
};

// Seeded accounts rather than createUser(), so the emails and names on screen (and the admin user
// count) are the same on every run and in every capture.
const [seedAdmin, seedUser] = SEED_USERS;
const ACCOUNT = {
  public: undefined,
  guest: undefined,
  user: { email: seedUser.email, password: SEED_PASSWORD },
  admin: { email: seedAdmin.email, password: SEED_PASSWORD },
};

for (const viewport of VIEWPORTS) {
  for (const colorScheme of COLOR_SCHEMES) {
    test.describe(`${viewport} · ${colorScheme}`, () => {
      test.use({ ...DEVICES[viewport], colorScheme });

      for (const { path, access } of FEATURES) {
        test(path, async ({ baseURL, page }) => {
          const account = ACCOUNT[access];
          if (account) {
            await loginAs(page, account);
          }

          const response = await page.goto(path, { waitUntil: 'networkidle' });
          expect(response?.status(), `${path} should render, not error`).toBe(200);
          await page.evaluate(async () => document.fonts.ready);
          expect(page.url(), `${path} should not redirect`).toBe(new URL(path, baseURL).href);

          await page.screenshot({
            path: join(SCREENSHOTS_DIR, screenshotFile(path, viewport, colorScheme)),
            fullPage: true,
            animations: 'disabled',
          });
        });
      }
    });
  }
}
