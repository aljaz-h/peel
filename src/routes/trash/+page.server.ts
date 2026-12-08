import { fail } from '@sveltejs/kit';
import { getDbHandle } from '#lib/server/db';
import {
  emptyTrash,
  listTrash,
  permanentlyDeleteTransaction,
  restoreTransaction
} from '#lib/server/queries/transactions';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
  const handle = getDbHandle();
  const items = listTrash(handle, locals.user!.id, 200);
  return { items };
};

export const actions: Actions = {
  restore: async ({ request, locals }) => {
    const formData = await request.formData();
    const id = String(formData.get('id') ?? '');
    if (!id) return fail(400, { error: 'Missing item ID.' });
    restoreTransaction(getDbHandle(), locals.user!.id, id);
    return { restored: true };
  },

  deletePermanent: async ({ request, locals }) => {
    const formData = await request.formData();
    const id = String(formData.get('id') ?? '');
    if (!id) return fail(400, { error: 'Missing item ID.' });
    permanentlyDeleteTransaction(getDbHandle(), locals.user!.id, id);
    return { deleted: true };
  },

  empty: async ({ locals }) => {
    emptyTrash(getDbHandle(), locals.user!.id);
    return { emptied: true };
  }
};
