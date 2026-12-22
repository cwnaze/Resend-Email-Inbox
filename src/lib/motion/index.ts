/**
 * The motion system's script half (DESIGN.md "Motion"; the CSS half is in `routes/layout.css`).
 *
 * - `reveal`: a Svelte action, scroll-into-view reveal (see `reveal.ts`).
 * - `stagger(i)`: the inline style for an `.enter-row` / `.enter-plate` at position `i`, capped
 *   so a long list arrives in at most `STAGGER_CAP` steps, and `null` (no entrance at all) past
 *   `ENTER_LIMIT`, where a row is below the fold anyway and `reveal` takes over.
 * - `entersAt(i, pageSize)`: the position to stagger by in a paged list, so a page appended by
 *   Load more staggers from its own first row rather than from row 50.
 */
export { reveal } from './reveal';

export const STAGGER_CAP = 10;
export const ENTER_LIMIT = 16;

export function entersAt(i: number, pageSize: number): number {
	return pageSize > 0 ? i % pageSize : i;
}

/** `--i` for an entrance, or null when the element should simply be there. */
export function stagger(i: number): string | null {
	return i < ENTER_LIMIT ? `--i: ${Math.min(i, STAGGER_CAP)}` : null;
}
