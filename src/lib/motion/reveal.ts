/**
 * `use:reveal`: content below the fold rises into view as it scrolls in (DESIGN.md "Motion").
 *
 * One IntersectionObserver for the whole app, so a 1000-row list costs one observer, not a
 * thousand; each element is observed until its first answer and then, if it had to wait, until it
 * shows, and is never touched again.
 *
 * Nothing is hidden up front. The observer's first answer for an element decides: if it is
 * already on screen (or above it) it is left alone, because the page's own entrance, if any,
 * handles it; only if it is below the viewport does it get `data-reveal="wait"` (transparent, a
 * few px low). It can't be seen there, so hiding it never flashes. When it scrolls in it gets
 * `data-reveal="in"`, which plays `rise-in` once (`layout.css`), staggered by its place in the
 * batch that arrived together; the attribute is removed when the animation ends. With JavaScript
 * off or before hydration, everything simply shows.
 *
 * Under reduced motion it never waits: the content is just there.
 *
 *   <li use:reveal>…</li>
 */
import type { Action } from 'svelte/action';

/** How many elements of one batch get their own stagger step; the rest share the last. */
const BATCH_CAP = 5;

let observer: IntersectionObserver | null = null;
const seen = new WeakSet<Element>();

function reducedMotion(): boolean {
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function finish(event: AnimationEvent) {
	const el = event.currentTarget as HTMLElement;
	if (event.target !== el || event.animationName !== 'rise-in') return;
	el.removeAttribute('data-reveal');
	el.style.removeProperty('--ri');
	el.removeEventListener('animationend', finish);
}

function getObserver(): IntersectionObserver {
	observer ??= new IntersectionObserver(
		(entries) => {
			let batch = 0;
			for (const entry of entries) {
				const el = entry.target as HTMLElement;
				if (!seen.has(el)) {
					seen.add(el);
					const below =
						!entry.isIntersecting &&
						entry.boundingClientRect.top >= (entry.rootBounds?.bottom ?? window.innerHeight);
					if (below) el.setAttribute('data-reveal', 'wait');
					else observer?.unobserve(el);
					continue;
				}
				if (!entry.isIntersecting || el.getAttribute('data-reveal') !== 'wait') continue;
				observer?.unobserve(el);
				el.style.setProperty('--ri', String(Math.min(batch++, BATCH_CAP)));
				el.addEventListener('animationend', finish);
				el.setAttribute('data-reveal', 'in');
			}
		},
		// Start a hair before the edge: a fast scroll then finds rows already arriving rather than
		// a blank stretch of plate, and the rise is still seen.
		{ rootMargin: '0px 0px 32px 0px' }
	);
	return observer;
}

export const reveal: Action<HTMLElement> = (el) => {
	if (typeof IntersectionObserver === 'undefined' || reducedMotion()) return;
	getObserver().observe(el);
	return {
		destroy() {
			observer?.unobserve(el);
			el.removeEventListener('animationend', finish);
		}
	};
};
