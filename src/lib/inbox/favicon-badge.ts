// The unread badge on the tab's favicon (US-M08). Browser only.
//
// Draws the app's own favicon (the `/\/\` mark on its night square) onto a
// canvas with a square ember tab in the lower right carrying the count, and
// swaps it in as the icon; at zero the original icon comes back untouched. The
// badge is square, never a dot: the chart has no circles (DESIGN.md, the
// Neatline Rule). The ember is the dusk one whatever the page theme, because the
// icon itself is always the night square.
import { faviconBadgeText } from './pulse';

const SIZE = 64;
const EMBER = '#ff8f62';
const EMBER_INK = '#0b1322';

let original: string | null = null;
let base: Promise<HTMLImageElement> | null = null;
let drawn = -1;
let generation = 0;

function iconLink(): HTMLLinkElement | null {
	return document.querySelector<HTMLLinkElement>('link[rel="icon"]');
}

function loadBase(href: string): Promise<HTMLImageElement> {
	base ??= new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve(image);
		image.onerror = reject;
		image.src = href;
	});
	return base;
}

/** Shows `unread` on the favicon; 0 restores the original. Safe to call often. */
export async function setFaviconBadge(unread: number): Promise<void> {
	const link = iconLink();
	if (!link) return;
	original ??= link.href;
	const count = Math.max(0, unread);
	if (count === drawn) return;
	drawn = count;
	const mine = ++generation;

	if (count === 0) {
		link.href = original;
		return;
	}

	try {
		const image = await loadBase(original);
		if (mine !== generation) return;
		const canvas = document.createElement('canvas');
		canvas.width = SIZE;
		canvas.height = SIZE;
		const context = canvas.getContext('2d');
		if (!context) return;
		context.drawImage(image, 0, 0, SIZE, SIZE);

		const text = faviconBadgeText(count);
		const width = text.length > 1 ? 44 : 34;
		const height = 34;
		const x = SIZE - width;
		const y = SIZE - height;
		// A night neatline around the tab so it reads against the ochre ridges.
		context.fillStyle = EMBER_INK;
		context.fillRect(x - 3, y - 3, width + 3, height + 3);
		context.fillStyle = EMBER;
		context.fillRect(x, y, width, height);
		context.fillStyle = EMBER_INK;
		context.font = `800 ${text.length > 1 ? 26 : 30}px "Martian Mono Variable", ui-monospace, Menlo, monospace`;
		context.textAlign = 'center';
		context.textBaseline = 'middle';
		context.fillText(text, x + width / 2, y + height / 2 + 2);

		link.href = canvas.toDataURL('image/png');
	} catch {
		// An icon that can't be drawn stays the plain icon; the title still counts.
		drawn = -1;
	}
}

/** Puts the original icon back (the shell unmounting, e.g. on logout). */
export function resetFaviconBadge(): void {
	generation += 1;
	drawn = -1;
	const link = iconLink();
	if (link && original) link.href = original;
}
