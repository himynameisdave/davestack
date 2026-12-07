import { z } from 'zod';

export const updateProfileSchema = z.object({
  name: z.string().min(1, 'Name is required').max(100),
});

export const renamePasskeySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1, 'Name is required').max(60),
});

export const revokePasskeySchema = z.object({
  id: z.string().min(1, 'Invalid passkey'),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type RenamePasskeyInput = z.infer<typeof renamePasskeySchema>;
export type RevokePasskeyInput = z.infer<typeof revokePasskeySchema>;
