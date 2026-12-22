// Keyboard shortcuts (US-M07): the registry every binding lives in.
//
// One global keydown handler (`Shortcuts.svelte`, mounted once in the `(app)`
// shell) consults this registry; nothing else in the app listens for bare
// keys. A feature adds a binding by registering it, and gets a line in the `?`
// help overlay for free, because the overlay renders this same list:
//
//   import { registerShortcuts } from '$lib/shortcuts/registry.svelte';
//   const off = registerShortcuts([
//     {
//       id: 'list.select',
//       scope: 'list',
//       keys: ['x'],
//       label: 'Select the row under the cursor',
//       run: () => toggle()
//     }
//   ]);
//   // …and call `off()` on destroy (an `$effect` return, or `onDestroy`).
//
// **Key syntax.** Each entry of `keys` is one way to trigger the binding; a
// space separates the steps of a sequence (`'g i'`). A step is the event's
// `key`: a printable character as typed (`'e'`, `'#'`, `'?'`, `'/'`), or a
// named key (`'Enter'`, `'Escape'`). A **letter** typed with Shift is written
// `'Shift+U'`; for every other character Shift is already part of the
// character (`'#'` is Shift+3), so it is not written. Bindings never fire with
// Ctrl, Cmd or Alt held (those belong to the browser and to compose's
// Cmd/Ctrl+Enter), nor while focus is in a text field.
//
// **Scopes.** `list` is active on the thread list (`/inbox`), `thread` on the
// thread view, `global` everywhere in the `(app)` group. A scoped binding wins
// over a global one with the same key. Two bindings in the same scope with the
// same key: the later registration wins, so a feature can override a default.
//
// No DOM here: matching is pure, so the handler stays a thin adapter.

import { untrack } from 'svelte';

export type ShortcutScope = 'list' | 'thread' | 'global';

export interface Shortcut {
	/** Unique and stable, e.g. `list.archive`. Re-registering an id replaces the old binding. */
	id: string;
	scope: ShortcutScope;
	/** Alternatives; each may be a sequence (`'g i'`). See the key syntax above. */
	keys: string[];
	/** The help overlay's line: a verb phrase, sentence case, no period. */
	label: string;
	/** Hidden from the help overlay (an alias already listed elsewhere). */
	hidden?: boolean;
	run: (event: KeyboardEvent) => void | Promise<void>;
}

/** Help-overlay order and headings. */
export const SHORTCUT_SCOPES: { scope: ShortcutScope; title: string }[] = [
	{ scope: 'list', title: 'Thread list' },
	{ scope: 'thread', title: 'Reading a thread' },
	{ scope: 'global', title: 'Anywhere' }
];

/** How long the second key of a sequence (`g` then `i`) may take. */
export const SEQUENCE_TIMEOUT_MS = 1500;

// `raw`: bindings are replaced, never mutated, and must stay the objects callers registered
// (unregistering compares by identity, which a deep proxy would break).
// Reactive so the help overlay re-renders when a feature registers late.
class Registry {
	list = $state.raw<Shortcut[]>([]);
}
const registry = new Registry();

/** Every registered binding, in registration order. */
export function shortcuts(): readonly Shortcut[] {
	return registry.list;
}

/** Adds bindings; returns the function that removes exactly these again. */
export function registerShortcuts(bindings: Shortcut[]): () => void {
	const ids = bindings.map((b) => b.id);
	// Untracked, so registering from an `$effect` doesn't make that effect depend on (and
	// re-run with) the very list it just wrote.
	untrack(() => {
		registry.list = [...registry.list.filter((b) => !ids.includes(b.id)), ...bindings];
	});
	return () =>
		untrack(() => {
			registry.list = registry.list.filter((b) => !(ids.includes(b.id) && bindings.includes(b)));
		});
}

/**
 * The step a keydown spells, in the registry's key syntax, or null for an
 * event no binding may ever match (a modifier held, or a bare modifier key).
 */
export function keyStep(
	event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>
): string | null {
	if (event.ctrlKey || event.metaKey || event.altKey) return null;
	const { key } = event;
	if (key === 'Shift' || key === 'Control' || key === 'Meta' || key === 'Alt' || key === 'Dead')
		return null;
	if (key.length === 1) {
		// A letter's case says whether Shift was held (Caps Lock aside, which reads as Shift).
		if (/^[A-Z]$/.test(key)) return `Shift+${key}`;
		return key;
	}
	return event.shiftKey ? `Shift+${key}` : key;
}

export type MatchResult =
	{ kind: 'run'; shortcut: Shortcut } | { kind: 'pending'; steps: string[] } | { kind: 'none' };

/**
 * Resolves the steps typed so far against the bindings active in `scope`.
 *
 * A complete match runs; a strict prefix of some sequence waits for the next
 * key; anything else is no match (and the caller drops the pending steps).
 * The active scope is searched before `global`, and later registrations before
 * earlier ones, which is what makes overriding work.
 */
export function matchSteps(
	steps: string[],
	scope: ShortcutScope | null,
	list: readonly Shortcut[] = registry.list
): MatchResult {
	const typed = steps.join(' ');
	const active = [
		...list.filter((b) => b.scope === scope).reverse(),
		...list.filter((b) => b.scope === 'global').reverse()
	];
	for (const binding of active) {
		if (binding.keys.includes(typed)) return { kind: 'run', shortcut: binding };
	}
	const prefix = `${typed} `;
	if (active.some((b) => b.keys.some((k) => k.startsWith(prefix)))) {
		return { kind: 'pending', steps };
	}
	return { kind: 'none' };
}

/** How a key step is printed in the help overlay (`Shift+U` → `⇧U` would break the ASCII rule). */
export function keyLabel(step: string): string {
	switch (step) {
		case 'Enter':
			return 'enter';
		case 'Escape':
			return 'esc';
		default:
			return step.startsWith('Shift+') ? `shift+${step.slice(6)}` : step;
	}
}

/** Whether the `?` help overlay is open; the shell's `[?] shortcuts` hint opens it too. */
export const shortcutHelp = $state({ open: false });
