/**
 * Theme toggle (night by default, and a light "day" theme).
 *
 * Tokens themselves live as CSS custom properties in src/routes/layout.css:
 * `:root` (and `[data-theme="dark"]`) define the dark palette, a
 * `prefers-color-scheme: light` media query supplies the light palette as
 * the OS-default fallback, and `[data-theme="light"]` lets an explicit user
 * choice always win over the OS preference. This module just manages that
 * `data-theme` attribute plus persistence, so any component can call
 * `setTheme`/`toggleTheme` without duplicating the storage/DOM logic.
 */

export type Theme = 'dark' | 'light';

const STORAGE_KEY = 'dusk-terminal-theme';

function isTheme(value: string | null): value is Theme {
	return value === 'dark' || value === 'light';
}

function readStoredTheme(): Theme | null {
	if (typeof localStorage === 'undefined') return null;
	const stored = localStorage.getItem(STORAGE_KEY);
	return isTheme(stored) ? stored : null;
}

/** Reactive current theme, or `null` if the user hasn't made an explicit choice
 *  (in which case `prefers-color-scheme` in CSS drives the palette). */
export const themeState = $state<{ current: Theme | null }>({
	current: null
});

export function initTheme(): void {
	themeState.current = readStoredTheme();
}

export function applyTheme(theme: Theme | null): void {
	themeState.current = theme;
	if (typeof document === 'undefined') return;
	if (theme === null) {
		document.documentElement.removeAttribute('data-theme');
		localStorage.removeItem(STORAGE_KEY);
		return;
	}
	document.documentElement.setAttribute('data-theme', theme);
	localStorage.setItem(STORAGE_KEY, theme);
}

export function toggleTheme(): void {
	// No explicit choice means night: the redesign makes dark the default whatever the OS prefers
	// (layout.css), so the first toggle always goes to the daylight chart.
	const effectiveCurrent = themeState.current ?? 'dark';
	const next = effectiveCurrent === 'dark' ? 'light' : 'dark';
	// Dusk to daylight is a cross-fade of the whole sheet, field included (a view transition
	// marked `data-vt="theme"`, styled in layout.css), not a hard flip. Reduced motion, or a
	// browser without view transitions, flips at once.
	const root = document.documentElement;
	if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
		applyTheme(next);
		return;
	}
	root.dataset.vt = 'theme';
	const transition = document.startViewTransition(() => applyTheme(next));
	void transition.finished.finally(() => delete root.dataset.vt);
}
