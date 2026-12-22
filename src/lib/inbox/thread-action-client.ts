// Browser side of thread actions (US-M01): the `use:enhance` handler every
// thread-action form uses, and the programmatic POST behind Undo.
//
// Not pure (it navigates and fetches), so it is kept apart from
// `thread-ops.ts`. The server side is `server/inbox/thread-actions.ts`; every
// action there answers with a 303, and this file is what turns that into "stay
// put and refresh" or "follow it", plus the toast.
import { applyAction, deserialize } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import { resolve } from '$app/paths';
import type { SubmitFunction } from '@sveltejs/kit';
import { toast } from '$lib/components/toast.svelte';
import { inverseThreadOp, threadOpMessage, THREAD_ID_FIELD, type ThreadOp } from './thread-ops';

/**
 * POSTs `op` for `ids` to the list route's actions, the way a form would, and
 * refreshes the page's data. True when the server accepted it.
 *
 * Used by Undo, which has no form to submit (the form that did the original
 * action may already be gone — archiving from the thread page lands on the
 * list). `x-sveltekit-action` makes SvelteKit answer with an `ActionResult`
 * instead of following the 303.
 */
export async function postThreadOp(op: ThreadOp, ids: string[]): Promise<boolean> {
	const body = new FormData();
	for (const id of ids) body.append(THREAD_ID_FIELD, id);
	try {
		const response = await fetch(`${resolve('/(app)/inbox')}?/${op}`, {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		const result = deserialize(await response.text());
		if (result.type !== 'redirect' && result.type !== 'success') return false;
		await invalidateAll();
		return true;
	} catch {
		return false;
	}
}

/** The toast for a finished op, with Undo when the op has an inverse. */
export function announceThreadOp(op: ThreadOp, ids: string[]): void {
	const inverse = inverseThreadOp(op);
	toast.show(threadOpMessage(op, ids.length), {
		action: inverse
			? {
					label: 'Undo',
					run: async () => {
						const ok = await postThreadOp(inverse, ids);
						if (ok) toast.show('Undone.', { duration: 3000 });
						else toast.show('Couldn’t undo. Try again from the thread.', { tone: 'danger' });
					}
				}
			: undefined
	});
}

/**
 * `use:enhance={enhanceThreadOp('archive', [id], { follow: true })}`.
 *
 * - `follow: true` follows the action's 303 (archive from the thread page goes
 *   back to the list); `false` stays where the form is and refreshes the data,
 *   keeping scroll and focus (starring a row).
 * - On success, the toast. On failure, a danger toast — the form stays on the
 *   page, so the owner can try again.
 *
 * The ids are passed in rather than read back from the response: the server
 * redirects and returns no data, which is what keeps the no-JS path identical.
 */
export function enhanceThreadOp(
	op: ThreadOp,
	ids: string[],
	options: { follow?: boolean; announce?: boolean } = {}
): SubmitFunction {
	return () =>
		async ({ result }) => {
			if (result.type === 'redirect') {
				if (options.follow) await applyAction(result);
				else await invalidateAll();
				if (options.announce !== false) announceThreadOp(op, ids);
				return;
			}
			if (result.type === 'error' || result.type === 'failure') {
				toast.show(
					result.type === 'error' && result.status === 401
						? 'Your session has ended. Log in again.'
						: 'That didn’t go through. Try again.',
					{ tone: 'danger' }
				);
				return;
			}
			await applyAction(result);
		};
}
