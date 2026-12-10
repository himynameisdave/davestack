import { fileURLToPath } from 'node:url';

// Shared by the screenshots spec (which writes the files) and scripts/pr-screenshots.ts (which
// uploads them), so both agree on where each capture lives.

export const SCREENSHOTS_DIR = fileURLToPath(new URL('../../screenshots/', import.meta.url));

export const VIEWPORTS = ['desktop', 'mobile'] as const;
export const COLOR_SCHEMES = ['light', 'dark'] as const;

export type Viewport = (typeof VIEWPORTS)[number];
export type ColorScheme = (typeof COLOR_SCHEMES)[number];

/** `/` → `index--desktop--light.png`, `/admin/users` → `admin_users--mobile--dark.png`. */
export function screenshotFile(path: `/${string}`, viewport: Viewport, colorScheme: ColorScheme): string {
  const slug = path === '/' ? 'index' : path.slice(1).replaceAll('/', '_');
  return `${slug}--${viewport}--${colorScheme}.png`;
}
