/**
 * `use:plate={level}` marks an element as a raised plate on the contour chart: the field fades its
 * contours around it and casts an ASCII hachure shadow down and to the right, deeper for higher
 * levels (1 = a page's main plate, 2 = something lifted above it, like an open message).
 *
 * The element still needs its own face (`plate` utility or a background): the field only draws
 * what lies outside it.
 */
import type { Action } from 'svelte/action';
import { registerPlate } from './field';

export const plate: Action<HTMLElement, number | undefined> = (el, level = 1) => {
	let unregister = registerPlate(el, level);
	return {
		update(next = 1) {
			unregister();
			unregister = registerPlate(el, next);
		},
		destroy() {
			unregister();
		}
	};
};
