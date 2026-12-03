import { anything, assert, property, record, string } from 'fast-check';
import { describe, expect, it } from 'vitest';

import { forgotPasswordSchema, loginSchema, renamePasskeySchema, resetPasswordSchema, signupSchema } from './auth';

const schemas = [
  { name: 'loginSchema', schema: loginSchema },
  { name: 'signupSchema', schema: signupSchema },
  { name: 'forgotPasswordSchema', schema: forgotPasswordSchema },
  { name: 'resetPasswordSchema', schema: resetPasswordSchema },
  { name: 'renamePasskeySchema', schema: renamePasskeySchema },
] as const;

describe.each(schemas)('$name', ({ schema }) => {
  const keys = Object.keys(schema.shape);

  // parseForm hands every schema a record of strings, one per field.
  it('safeParse never throws on any strings in its fields', () => {
    const input = record(Object.fromEntries(keys.map((key) => [key, string({ unit: 'binary' })])));
    assert(
      property(input, (values) => {
        const result = schema.safeParse(values);
        expect(result.success).toBeTypeOf('boolean');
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
