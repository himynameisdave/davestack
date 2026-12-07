import { array, assert, constantFrom, oneof, property, string } from 'fast-check';
import { describe, expect, it } from 'vitest';

import { resolveLimiterKey } from './rate-limit';

describe('resolveLimiterKey properties', () => {
  // The limiter reads event.url.pathname, i.e. the path after URL parsing (dot segments resolved,
  // backslashes turned into slashes). Build raw paths from the pieces that change that parse, plus
  // real route names so a carve-out for one route would show up.
  const fragment = constantFrom(
    '/',
    '\\',
    '.',
    '..',
    '%2e',
    '%2E%2e',
    '%61',
    'api',
    'auth',
    'sign-in',
    'account',
    'login',
    'admin',
  );
  const pathname = oneof(
    string({ unit: 'binary' }),
    array(fragment, { maxLength: 8 }).map((parts) => parts.join('')),
  ).map((raw) => new URL(`https://app.test/${raw}`).pathname);
  const method = constantFrom('GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS');

  it('puts every Better Auth path on the strict auth tier, whatever the method', () => {
    assert(
      property(pathname, method, (path, verb) => {
        expect(resolveLimiterKey(`/api/auth/${path.slice(1)}`, verb)).toBe('auth');
      }),
    );
  });

  it('limits every API request, whatever the method', () => {
    assert(
      property(pathname, method, (path, verb) => {
        expect(resolveLimiterKey(`/api/${path.slice(1)}`, verb)).not.toBeNull();
      }),
    );
  });

  it('limits every POST, whatever the path', () => {
    assert(
      property(pathname, (path) => {
        expect(resolveLimiterKey(path, 'POST')).not.toBeNull();
      }),
    );
  });
});
