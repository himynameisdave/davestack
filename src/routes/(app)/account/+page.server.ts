import { fail, redirect } from '@sveltejs/kit';

import { renamePasskeySchema, revokePasskeySchema, updateProfileSchema } from '#lib/schemas/account.js';
import { prisma } from '#lib/server/db.js';
import { formError, parseForm } from '#lib/server/form.js';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user) {
    redirect(303, '/login');
  }

  const passkeys = await prisma.passkey.findMany({
    where: { userId: locals.user.id },
    select: { id: true, name: true, deviceType: true, backedUp: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });

  return { passkeys };
};

export const actions: Actions = {
  updateProfile: async ({ request, locals }) => {
    if (!locals.user) {
      redirect(303, '/login');
    }

    const { parsed } = await parseForm(request, updateProfileSchema);
    if (!parsed.success) {
      return fail(400, { action: 'updateProfile', error: formError(parsed.error) });
    }

    await prisma.user.update({ where: { id: locals.user.id }, data: { name: parsed.data.name } });
    return { action: 'updateProfile', success: true };
  },

  // Rename is the one mutation Better Auth's client doesn't expose, so it goes
  // straight to Prisma — scoped to the session user's id so nobody can rename
  // someone else's passkey.
  renamePasskey: async ({ request, locals }) => {
    if (!locals.user) {
      redirect(303, '/login');
    }

    const { parsed } = await parseForm(request, renamePasskeySchema);
    if (!parsed.success) {
      return fail(400, { action: 'renamePasskey', error: formError(parsed.error) });
    }

    const result = await prisma.passkey.updateMany({
      where: { id: parsed.data.id, userId: locals.user.id },
      data: { name: parsed.data.name },
    });
    if (result.count === 0) {
      return fail(404, { action: 'renamePasskey', error: 'Passkey not found' });
    }
    return { action: 'renamePasskey', success: true };
  },

  revokePasskey: async ({ request, locals }) => {
    if (!locals.user) {
      redirect(303, '/login');
    }

    const { parsed } = await parseForm(request, revokePasskeySchema);
    if (!parsed.success) {
      return fail(400, { action: 'revokePasskey', error: formError(parsed.error) });
    }

    await prisma.passkey.deleteMany({ where: { id: parsed.data.id, userId: locals.user.id } });
    return { action: 'revokePasskey', success: true };
  },
};
