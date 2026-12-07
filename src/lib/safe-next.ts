// A placeholder origin to resolve against: anything that resolves elsewhere is an off-site redirect.
const ORIGIN = 'https://safe-next.invalid';

export function safeNext(next: string | null, fallback: string): string {
  if (!next?.startsWith('/') || next.startsWith('//') || next.includes('\\')) {
    return fallback;
  }
  // Browsers strip tabs and newlines and resolve dot segments before following a redirect, so
  // `/\t/evil.com` lands on evil.com and `/x/../api/` on /api/. Check the URL the browser will see,
  // and return that normalized form rather than the raw string — re-checking it, since `/..//`
  // normalizes to a protocol-relative `//`.
  let url: URL;
  try {
    url = new URL(next, ORIGIN);
  } catch {
    return fallback;
  }
  const path = url.pathname + url.search + url.hash;
  if (url.origin !== ORIGIN || path.startsWith('//') || url.pathname.startsWith('/api/')) {
    return fallback;
  }
  return path;
}
