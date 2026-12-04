import { array, assert, constantFrom, oneof, property, record, string } from 'fast-check';
import { describe, expect, it } from 'vitest';

import { escapeHtml } from './escape';
import { buildActionEmail, buildEmailLayout } from './layout';
import { magicLinkTemplate } from './magic-link';
import { resetPasswordTemplate } from './reset-password';
import { verifyEmailTemplate } from './verify-email';

const YEAR = new Date().getFullYear();

describe(escapeHtml, () => {
  it('escapes the five HTML-significant characters', () => {
    expect(escapeHtml('<')).toBe('&lt;');
    expect(escapeHtml('>')).toBe('&gt;');
    expect(escapeHtml('&')).toBe('&amp;');
    expect(escapeHtml('"')).toBe('&quot;');
    expect(escapeHtml("'")).toBe('&#39;');
  });

  it('escapes ampersands before other entities (no double-encoding)', () => {
    expect(escapeHtml('<a href="x&y">')).toBe('&lt;a href=&quot;x&amp;y&quot;&gt;');
  });

  it('leaves safe text untouched', () => {
    expect(escapeHtml('https://example.com/verify')).toBe('https://example.com/verify');
  });
});

describe(buildEmailLayout, () => {
  it('wraps content in the neutral davestack shell', () => {
    const html = buildEmailLayout('<p data-marker>inner</p>');
    expect(html).toContain('<p data-marker>inner</p>');
    expect(html).toContain('davestack');
    expect(html).toContain(`&copy; ${YEAR} davestack`);
    expect(html).not.toContain('smallreads');
  });
});

const templates = [
  { name: 'verifyEmailTemplate', build: verifyEmailTemplate },
  { name: 'magicLinkTemplate', build: magicLinkTemplate },
  { name: 'resetPasswordTemplate', build: resetPasswordTemplate },
] as const;

describe('action templates', () => {
  const url = 'https://example.com/action?token=abc123&next=/home';

  describe.each(templates)('$name', ({ build }) => {
    const message = build(url);

    it('returns a non-empty subject, html, and text', () => {
      expect(message.subject.length).toBeGreaterThan(0);
      expect(message.html.length).toBeGreaterThan(0);
      expect(message.text.length).toBeGreaterThan(0);
    });

    it('renders through the shared layout', () => {
      expect(message.html).toContain('davestack');
      expect(message.html).toContain(`&copy; ${YEAR} davestack`);
    });

    it('escapes the url in html but keeps it raw in text', () => {
      expect(message.html).toContain(`href="${escapeHtml(url)}"`);
      expect(message.html).toContain('token=abc123&amp;next=/home');
      expect(message.html).not.toContain('token=abc123&next');
      expect(message.text).toContain(url);
    });
  });
});

function unescapeHtml(html: string) {
  return html
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
}

// Lean on markup and entity-looking input so escaping bugs show up, not just random text.
const markupPiece = constantFrom('&', '<', '>', '"', "'", '&amp;', '&lt;', '&#39;', ';', '#', 'a');
const text = oneof(
  string({ unit: 'binary' }),
  array(markupPiece).map((parts) => parts.join('')),
);

describe('escapeHtml properties', () => {
  it('leaves no raw markup characters and only well-formed entities', () => {
    assert(
      property(text, (value) => {
        const escaped = escapeHtml(value);
        expect(escaped).not.toMatch(/[<>"']/u);
        expect(escaped.replaceAll(/&(?:amp|lt|gt|quot|#39);/gu, '')).not.toContain('&');
      }),
    );
  });

  it('round-trips through unescaping, so nothing is double-encoded', () => {
    assert(
      property(text, (value) => {
        expect(unescapeHtml(escapeHtml(value))).toBe(value);
      }),
    );
  });
});

// Count the characters that open or close tags and attributes.
function structure(html: string) {
  return html.replaceAll(/[^<>"']/gu, '').length;
}

describe('buildActionEmail properties', () => {
  const fields = record({ subject: text, heading: text, intro: text, cta: text, url: text, note: text });
  const empty = { subject: '', heading: '', intro: '', cta: '', url: '', note: '' };
  const baseline = structure(buildActionEmail(empty).html);

  it('escapes every field, so no input adds a tag or breaks out of an attribute', () => {
    assert(
      property(fields, (input) => {
        const { html } = buildActionEmail(input);
        expect(structure(html)).toBe(baseline);
        expect(html).toContain(`href="${escapeHtml(input.url)}"`);
      }),
    );
  });

  it('keeps every field raw in the plain-text part', () => {
    assert(
      property(fields, (input) => {
        const { text: plain } = buildActionEmail(input);
        for (const value of [input.heading, input.intro, input.url, input.note]) {
          expect(plain).toContain(value);
        }
      }),
    );
  });
});
