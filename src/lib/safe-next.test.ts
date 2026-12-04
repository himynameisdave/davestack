import { array, assert, constantFrom, oneof, pre, property, string } from 'fast-check';
import { describe, it, expect } from 'vitest';

import { safeNext } from './safe-next';

describe(safeNext, () => {
  const fallback = '/home';

  it('returns fallback for null', () => {
    expect(safeNext(null, fallback)).toBe(fallback);
  });

  it('returns fallback for empty string', () => {
    expect(safeNext('', fallback)).toBe(fallback);
  });

  it('returns fallback for paths without leading slash', () => {
    expect(safeNext('home', fallback)).toBe(fallback);
    expect(safeNext('http://evil.com', fallback)).toBe(fallback);
  });

  it('returns fallback for protocol-relative URLs', () => {
    expect(safeNext('//evil.com', fallback)).toBe(fallback);
    expect(safeNext('//evil.com/home', fallback)).toBe(fallback);
  });

  it('returns fallback for paths with backslashes', () => {
    expect(safeNext(String.raw`/\evil.com`, fallback)).toBe(fallback);
    expect(safeNext(String.raw`/foo\bar`, fallback)).toBe(fallback);
  });

  it('returns fallback for /api/ paths', () => {
    expect(safeNext('/api/auth/session', fallback)).toBe(fallback);
    expect(safeNext('/api/anything', fallback)).toBe(fallback);
  });

  it('returns fallback for paths a browser would resolve off-site or into /api/', () => {
    expect(safeNext('/\t/evil.com', fallback)).toBe(fallback);
    expect(safeNext('/\n/evil.com', fallback)).toBe(fallback);
    expect(safeNext('/..//evil.com', fallback)).toBe(fallback);
    expect(safeNext('/account/../api/auth/session', fallback)).toBe(fallback);
  });

  it('allows valid relative paths', () => {
    expect(safeNext('/home', fallback)).toBe('/home');
    expect(safeNext('/account', fallback)).toBe('/account');
    expect(safeNext('/account?tab=passkeys', fallback)).toBe('/account?tab=passkeys');
  });

  it('uses the provided fallback', () => {
    expect(safeNext(null, '/account')).toBe('/account');
    expect(safeNext('//evil.com', '/account')).toBe('/account');
  });
});

describe('safeNext properties', () => {
  const origin = 'https://app.test';
  // Plain random strings almost never hit the dangerous shapes (`/\t/evil.com` is an off-site
  // redirect), so also build paths purely from the pieces that matter to URL parsing.
  const fragment = constantFrom('/', '\\', '\t', '\n', '\r', '.', '..', '%2f', '@', 'api', 'evil.com');
  const candidate = oneof(
    string({ unit: 'binary' }),
    string({ unit: 'binary' }).map((value) => `/${value}`),
    array(fragment, { maxLength: 6 }).map((parts) => `/${parts.join('')}`),
  );
  const runs = { numRuns: 1000 };

  it('never redirects off-site or into /api/', () => {
    assert(
      property(candidate, (next) => {
        const url = new URL(safeNext(next, '/home'), origin);
        expect(url.origin).toBe(origin);
        expect(url.pathname.startsWith('/api/')).toBe(false);
      }),
      runs,
    );
  });

  it('is stable when applied to its own output', () => {
    assert(
      property(candidate, (next) => {
        const once = safeNext(next, '/home');
        expect(safeNext(once, '/home')).toBe(once);
      }),
      runs,
    );
  });

  // The (app) guard redirects to `/login?next=<pathname + search>`, and login sends the user back
  // through safeNext. Normalizing must not lose or alter a real destination on the way.
  it('returns any app URL the (app) guard sends to /login?next= unchanged', () => {
    const piece = oneof(string({ unit: 'binary' }), constantFrom('/', '.', '..', '%', '%2f', '?', '#', '&', '=', ' ', '+'));
    assert(
      property(array(piece, { maxLength: 6 }), (parts) => {
        const url = new URL(`${origin}/${parts.join('')}`);
        // /api/ isn't behind the guard; a `//` path is refused on purpose and falls back to /home.
        pre(!url.pathname.startsWith('/api/') && !url.pathname.startsWith('//'));
        const next = url.pathname + url.search;
        const login = new URL(`/login?next=${encodeURIComponent(next)}`, origin);
        expect(safeNext(login.searchParams.get('next'), '/home')).toBe(next);
      }),
      runs,
    );
  });
});
