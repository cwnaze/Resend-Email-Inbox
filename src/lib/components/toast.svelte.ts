// The app's one toast (US-M01). Shared state, rendered by `Toaster.svelte`,
// which the `(app)` shell mounts once. See `docs/notes/ui.md` for the contract.
//
//   import { toast } from '$lib/components/toast.svelte';
//   toast.show('Archived.', { action: { label: 'Undo', run: () => undo() } });
//   toast.show('Couldn’t archive. Try again.', { tone: 'danger' });
//
// One toast at a time: a new `show` replaces whatever is up, the way a status
// line does. That keeps the API to two calls and means a burst of actions can't
// stack a tower of notices over the list.

export type ToastAction = {
	/** The button's word, e.g. "Undo". Keep it one or two words. */
	label: string;
	/**
	 * Runs on click. The toast shows the action as busy until it settles, then
	 * closes — so `run` should show its own follow-up toast if it has news
	 * ("Undone.", or an error).
	 */
	run: () => unknown;
};

export type ToastOptions = {
	action?: ToastAction;
	/** `danger` for failures (coral text). Default is a plain notice. */
	tone?: 'default' | 'danger';
	/** Milliseconds before it closes on its own; paused while hovered or focused. */
	duration?: number;
};

export type Toast = {
	/** Changes on every `show`, so the view can restart its timer for a repeat message. */
	id: number;
	message: string;
	action?: ToastAction;
	tone: 'default' | 'danger';
	duration: number;
};

/** Long enough to read the message and reach Undo; Gmail's is a little shorter. */
export const DEFAULT_TOAST_MS = 7000;

let nextId = 1;

class ToastStore {
	current = $state<Toast | null>(null);

	show(message: string, options: ToastOptions = {}): void {
		this.current = {
			id: nextId++,
			message,
			action: options.action,
			tone: options.tone ?? 'default',
			duration: options.duration ?? DEFAULT_TOAST_MS
		};
	}

	/** Closes the toast. With an id, only if that toast is still the one up. */
	dismiss(id?: number): void {
		if (id === undefined || this.current?.id === id) this.current = null;
	}
}

export const toast = new ToastStore();
