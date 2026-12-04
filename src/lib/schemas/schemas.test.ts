import { anything, assert, property, record, string } from 'fast-check';
import { describe, expect, it, test } from 'vitest';
import { ZodObject } from 'zod';

// Collect every exported schema, so a new file or export in this folder is covered without
// touching this test.
const modules = import.meta.glob<Record<string, unknown>>(['./*.ts', '!./*.test.ts'], { eager: true });
const schemas = Object.entries(modules).flatMap(([file, exports]) =>
  Object.entries(exports)
    .filter((entry): entry is [string, ZodObject] => entry[1] instanceof ZodObject)
    .map(([name, schema]) => ({ name: `${file.slice(2)} ${name}`, schema })),
);

test('finds the schemas', () => {
  expect(schemas.length).toBeGreaterThanOrEqual(7);
});

describe.each(schemas)('$name', ({ schema }) => {
  const keys = Object.keys(schema.shape);

  // parseForm hands every schema a record of strings, one per field.
  it('safeParse never throws on any strings in its fields', () => {
    const input = record(Object.fromEntries(keys.map((key) => [key, string({ unit: 'binary' })])));
    assert(
      property(input, (values) => {
        expect(schema.safeParse(values).success).toBeTypeOf('boolean');
      }),
    );
  });

  it('safeParse never throws on arbitrary values', () => {
    assert(
      property(anything(), (value) => {
        expect(schema.safeParse(value).success).toBeTypeOf('boolean');
      }),
    );
  });
});
