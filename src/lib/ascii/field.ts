/**
 * The animated ASCII contour field behind the whole app (DESIGN.md, "the signature move").
 *
 * Two layers of contour lines, each drawn from a flowing, domain-warped noise height map:
 *  - far: small dim glyphs, slow drift, little parallax;
 *  - near: larger glyphs, index contours (every 5th) in ochre, faster drift, more parallax.
 * Each contour cell gets a glyph from the line's direction (`- \ | /`) and an alpha from its
 * distance to the line, so lines read continuous rather than stair-stepped. The glyph lattice is
 * anchored in world space and glides sub-pixel as the field drifts, so motion is smooth instead of
 * characters snapping cell to cell.
 *
 * Raised plates (anything with `use:plate`) are known to the field: contours fade as they approach
 * a plate (occlusion), and each plate casts an ASCII hachure shadow down and to the right whose
 * depth is its elevation. That is what makes the interface read as stacked terrain.
 *
 * Cost control: glyphs are blitted from a pre-rendered atlas; the height map is sampled once per
 * lattice point; frames are capped (30 fps, 24 on small screens); nothing runs while the tab is
 * hidden; with `prefers-reduced-motion` a single still frame is drawn and redrawn only on resize,
 * scroll, theme change or plate change.
 */
import { noise3 } from './noise';

/**
 * `born` is when the plate landed (performance.now() ms): for `LIFT_MS` after it, the plate's
 * shadow settles from `LIFT_LEVELS` higher down to its own level as the face fades in, so a plate
 * arriving on screen reads as landing on the chart. 0 means already settled (reduced motion);
 * -1 means it is waiting off screen for a scroll reveal (`data-reveal="wait"`) and casts nothing.
 */
export type Plate = { el: HTMLElement; level: number; born: number };

/** How long a landing plate's shadow takes to settle, matching `--duration-focal`. */
const LIFT_MS = 620;
/** How many levels higher a landing plate starts. */
const LIFT_LEVELS = 2;
/** How long the shadow takes to ink in, matching the face's fade (`--duration`). */
const LIFT_FADE_MS = 200;

/** The element whose entrance a plate rides: its own `.enter-plate`, or a wrapper's. */
function entranceHost(el: HTMLElement): HTMLElement {
	return el.closest<HTMLElement>('.enter-plate') ?? el;
}

/** When a plate's entrance starts: now plus its CSS animation delay, if it has one. */
function landingTime(el: HTMLElement): number {
	if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;
	const delay = parseFloat(getComputedStyle(entranceHost(el)).animationDelay) || 0;
	return performance.now() + delay * 1000;
}

// One registry per page, on globalThis: after a hot update Vite can serve this module to its two
// importers (plate.ts and TopoField.svelte) under different timestamps, i.e. as two instances, and
// a module-level Set would leave the field reading an empty copy while plates register in the other.
type Registry = { plates: Set<Plate>; invalidate: (() => void) | null };
const registry: Registry = ((globalThis as { __duskTopo?: Registry }).__duskTopo ??= {
	plates: new Set<Plate>(),
	invalidate: null
});
const plates = registry.plates;

/** Register a raised element so the field occludes contours around it and casts its shadow. */
export function registerPlate(el: HTMLElement, level: number): () => void {
	const p: Plate = { el, level, born: landingTime(el) };
	plates.add(p);
	registry.invalidate?.();
	// A plate can change size with no scroll or resize (a mail frame grows, a list filters); the
	// still frame drawn under reduced motion must follow it, or its shadow is left behind.
	const ro =
		typeof ResizeObserver === 'undefined'
			? null
			: new ResizeObserver(() => registry.invalidate?.());
	ro?.observe(el);
	return () => {
		ro?.disconnect();
		plates.delete(p);
		registry.invalidate?.();
	};
}

/** `lift`: extra levels while landing; `ink`: 0..1 opacity of the shadow while it inks in. */
type Rect = {
	l: number;
	t: number;
	r: number;
	b: number;
	level: number;
	lift: number;
	ink: number;
};

type LayerSpec = {
	fontPx: number;
	freq: number; // noise frequency per px
	levels: number; // contour lines per unit of height
	drift: [number, number]; // px per second
	evolve: number; // noise z per second
	warp: number;
	parallax: number; // px of pointer parallax at the screen edge
	scroll: number; // fraction of the content scroll the layer follows
	alpha: number;
	index: boolean;
	occlude: number; // how strongly contours fade near plates (0..1)
	/** `line`: directional glyphs; `dot`: dotted, like a topographic sheet's supplementary contours. */
	style: 'line' | 'dot';
};

const LAYERS: LayerSpec[] = [
	{
		fontPx: 10,
		freq: 1 / 520,
		levels: 8,
		drift: [-5, 2.2],
		evolve: 0.018,
		warp: 0.9,
		parallax: 5,
		scroll: 0.05,
		alpha: 0.8,
		index: false,
		occlude: 0.5,
		style: 'dot'
	},
	{
		fontPx: 14,
		freq: 1 / 760,
		levels: 10,
		drift: [12, -5],
		evolve: 0.028,
		warp: 1.25,
		parallax: 14,
		scroll: 0.16,
		alpha: 0.95,
		index: true,
		occlude: 1,
		style: 'line'
	}
];

const GLYPHS = ['-', '\\', '|', '/', '.', ':', '+'] as const;
const DOT = 4;
/** Hachure glyphs by distance from the plate's edge: the tonal ramp, dense to sparse. */
const HACHURE_RAMP = [3, 5, 4]; // / : .
const MARK = 6; // +
/** How far, in px, contours fade out approaching a plate. */
const OCCLUDE_PX = 96;
const FONT_FAMILY = `'Martian Mono Variable', ui-monospace, Menlo, monospace`;

type Colors = {
	ground: string;
	far: string;
	contour: string;
	index: string;
	hachure: string;
	shadow: string;
};

function readColors(): Colors {
	const s = getComputedStyle(document.documentElement);
	const v = (n: string, d: string) => s.getPropertyValue(n).trim() || d;
	return {
		ground: v('--dt-background', '#0b1322'),
		far: v('--dt-field-far', '#22375a'),
		contour: v('--dt-field-contour', '#35507a'),
		index: v('--dt-field-index', '#c8954f'),
		hachure: v('--dt-border', '#2c4166'),
		shadow: v('--dt-hachure', '#050b16')
	};
}

type Atlas = { canvas: HTMLCanvasElement; cw: number; ch: number; dpr: number };

/** One row of tiles per colour, one column per glyph, at device pixels. */
function buildAtlas(fontPx: number, colors: string[], dpr: number): Atlas {
	const probe = document.createElement('canvas').getContext('2d')!;
	probe.font = `400 ${fontPx}px ${FONT_FAMILY}`;
	const cw = Math.ceil(probe.measureText('M').width);
	const ch = Math.round(fontPx * 1.5);
	const canvas = document.createElement('canvas');
	canvas.width = Math.ceil(cw * GLYPHS.length * dpr);
	canvas.height = Math.ceil(ch * colors.length * dpr);
	const g = canvas.getContext('2d')!;
	g.scale(dpr, dpr);
	g.font = `400 ${fontPx}px ${FONT_FAMILY}`;
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	colors.forEach((c, row) => {
		g.fillStyle = c;
		GLYPHS.forEach((glyph, col) => g.fillText(glyph, col * cw + cw / 2, row * ch + ch / 2));
	});
	return { canvas, cw, ch, dpr };
}

/** Glyph column for a contour whose height gradient points along (gx, gy) in cell units. */
function glyphFor(gx: number, gy: number): number {
	// Tangent angle, folded into [0, 180).
	let a = (Math.atan2(gy, gx) * 180) / Math.PI + 90;
	a = ((a % 180) + 180) % 180;
	if (a < 22.5 || a >= 157.5) return 0; // -
	if (a < 67.5) return 1; // \
	if (a < 112.5) return 2; // |
	return 3; // /
}

function distToRect(x: number, y: number, r: Rect) {
	const dx = Math.max(r.l - x, 0, x - r.r);
	const dy = Math.max(r.t - y, 0, y - r.b);
	return Math.hypot(dx, dy);
}

export function mountField(
	canvas: HTMLCanvasElement,
	opts: { reducedMotion: boolean }
): () => void {
	const ctx = canvas.getContext('2d', { alpha: false })!;
	let dpr = 1;
	let w = 0;
	let h = 0;
	let colors = readColors();
	let atlases: Atlas[] = [];
	let hachureAtlas: Atlas;
	let raf = 0;
	let last = 0;
	let acc = 0;
	let time = 0; // seconds of field time
	const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
	const scrollRoot = () =>
		(document.querySelector('[data-scroll-root]') as HTMLElement | null) ??
		document.scrollingElement;

	function rebuild() {
		dpr = Math.min(window.devicePixelRatio || 1, 2);
		w = canvas.clientWidth;
		h = canvas.clientHeight;
		canvas.width = Math.round(w * dpr);
		canvas.height = Math.round(h * dpr);
		colors = readColors();
		atlases = LAYERS.map((l) =>
			buildAtlas(l.fontPx, l.index ? [colors.contour, colors.index] : [colors.far], dpr)
		);
		hachureAtlas = buildAtlas(12, [colors.contour, colors.index], dpr);
	}

	function plateRects(): Rect[] {
		const out: Rect[] = [];
		const now = performance.now();
		for (const p of plates) {
			// Waiting for a scroll reveal: invisible, so it neither occludes nor casts. It lands
			// when it shows.
			if (p.el.closest('[data-reveal="wait"]')) {
				p.born = -1;
				continue;
			}
			if (p.born === -1) p.born = opts.reducedMotion ? 0 : now;
			const r = p.el.getBoundingClientRect();
			if (r.width === 0 || r.bottom < -40 || r.top > h + 40) continue;
			let lift = 0;
			let ink = 1;
			if (p.born > 0) {
				const age = now - p.born;
				if (age >= LIFT_MS) p.born = 0;
				else {
					const t = Math.max(0, age) / LIFT_MS;
					lift = LIFT_LEVELS * 2 ** (-10 * t); // what an expo ease-out has left to go, like the face
					ink = Math.min(1, Math.max(0, age) / LIFT_FADE_MS);
				}
			}
			out.push({ l: r.left, t: r.top, r: r.right, b: r.bottom, level: p.level, lift, ink });
		}
		return out;
	}

	function drawLayer(spec: LayerSpec, atlas: Atlas, rects: Rect[], scrollY: number) {
		const { cw, ch } = atlas;
		// World-space origin of the screen's top-left corner: drift, pointer parallax, scroll.
		const ox = spec.drift[0] * time + pointer.x * spec.parallax;
		const oy = spec.drift[1] * time + pointer.y * spec.parallax + scrollY * spec.scroll;
		const k0 = Math.floor(ox / cw) - 1;
		const l0 = Math.floor(oy / ch) - 1;
		const cols = Math.ceil(w / cw) + 3;
		const rows = Math.ceil(h / ch) + 3;
		// Height at every lattice point (plus a ring for central differences).
		const z = time * spec.evolve;
		const L = spec.levels;
		const H = new Float32Array((cols + 2) * (rows + 2));
		for (let j = 0; j < rows + 2; j++) {
			const wy = (l0 + j - 1) * ch;
			for (let i = 0; i < cols + 2; i++) {
				const wx = (k0 + i - 1) * cw;
				const s = wx * spec.freq;
				const t = wy * spec.freq;
				const q = noise3(s * 0.55, t * 0.55, z * 0.7);
				const v =
					noise3(s + q * spec.warp, t - q * spec.warp, z) * 0.68 +
					noise3(s * 2.3 + 11.7, t * 2.3 - 4.1, z * 1.4) * 0.32;
				H[j * (cols + 2) + i] = v * L;
			}
		}
		const stride = cols + 2;
		const labels: { x: number; y: number; text: string; a: number }[] = [];
		const tw = cw * atlas.dpr;
		const th = ch * atlas.dpr;
		for (let j = 1; j <= rows; j++) {
			const sy = (l0 + j - 1) * ch - oy;
			if (sy < -ch || sy > h + ch) continue;
			for (let i = 1; i <= cols; i++) {
				const sx = (k0 + i - 1) * cw - ox;
				if (sx < -cw || sx > w + cw) continue;
				const c = j * stride + i;
				const v = H[c];
				const n = Math.round(v);
				// Everything in cell units: the contour is rasterized onto the character grid itself,
				// so a line gets one glyph per step the way hand-drawn ASCII lines do. (In pixels, a
				// diagonal crosses ~2.5 of these tall cells per row and comes out as `///`.)
				const gx = (H[c + 1] - H[c - 1]) / 2;
				const gy = (H[c + stride] - H[c - stride]) / 2;
				const g = Math.hypot(gx, gy);
				if (g < 1e-6) continue;
				const dist = Math.abs(v - n) / g;
				// Thin, 8-connected lines: one glyph per column (shallow) or per row (steep). The full
				// half-extent (|nx|+|ny|)/2 would also catch side neighbours and double the line.
				const reach = (0.5 * Math.max(Math.abs(gx), Math.abs(gy))) / g;
				if (dist > reach) continue;
				const f = 1 - dist / reach;
				let a = 0.45 + 0.55 * f * f * (3 - 2 * f);
				const cx = sx + cw / 2;
				const cy = sy + ch / 2;
				let inside = false;
				let near = Infinity;
				for (const r of rects) {
					const d = distToRect(cx, cy, r);
					if (d === 0) {
						inside = true;
						break;
					}
					if (d < near) near = d;
				}
				if (inside) continue;
				if (near < OCCLUDE_PX) a *= 1 - spec.occlude * (1 - near / OCCLUDE_PX) ** 1.5;
				if (a < 0.04) continue;
				const isIndex = spec.index && n % 5 === 0;
				// Spot elevations: a few contours carry their own height (20 m per contour interval,
				// so neighbouring labels step), the way a survey sheet labels its lines. Picked by
				// world cell, so a label travels with the land.
				if (
					spec.index &&
					near > 48 &&
					labels.length < 8 &&
					sx > 24 &&
					sx < w - 64 &&
					sy > 8 &&
					sy < h - 24
				) {
					const kw = k0 + i - 1;
					const lw = l0 + j - 1;
					if ((((kw * 73856093) ^ (lw * 19349663)) >>> 0) % 53 === 0) {
						const text = String(500 + n * 20);
						// One label per stretch of a contour: a repeated value close by reads as a stutter.
						const crowded = labels.some(
							(o) => Math.hypot(o.x - sx, o.y - sy) < (o.text === text ? 220 : 72)
						);
						if (!crowded) {
							labels.push({ x: sx, y: sy + ch / 2, text, a: f });
							continue;
						}
					}
				}
				ctx.globalAlpha = Math.min(1, a * spec.alpha * (isIndex ? 1 : 0.85));
				ctx.drawImage(
					atlas.canvas,
					(spec.style === 'dot' ? DOT : glyphFor(gx, gy)) * tw,
					(isIndex ? 1 : 0) * th,
					tw,
					th,
					Math.round(sx * dpr),
					Math.round(sy * dpr),
					tw,
					th
				);
			}
		}
		if (labels.length) {
			ctx.font = `500 ${Math.round(10 * dpr)}px ${FONT_FAMILY}`;
			ctx.textBaseline = 'middle';
			for (const l of labels) {
				const wpx = ctx.measureText(l.text).width;
				ctx.globalAlpha = 1;
				ctx.fillStyle = colors.ground;
				ctx.fillRect(
					Math.round((l.x - 3) * dpr),
					Math.round((l.y - 7) * dpr),
					wpx + 6 * dpr,
					14 * dpr
				);
				ctx.globalAlpha = 0.5 + 0.5 * l.a;
				ctx.fillStyle = colors.index;
				ctx.fillText(l.text, Math.round(l.x * dpr), Math.round(l.y * dpr));
			}
			ctx.globalAlpha = 1;
		}
	}

	/** Each plate casts a hatched shadow, down and right, as deep as its elevation. */
	function drawHachures(rects: Rect[]) {
		const { cw, ch } = hachureAtlas;
		const tw = cw * hachureAtlas.dpr;
		const th = ch * hachureAtlas.dpr;
		const glyph = (col: number, row: number, x: number, y: number) =>
			ctx.drawImage(
				hachureAtlas.canvas,
				col * tw,
				row * th,
				tw,
				th,
				Math.round(x * dpr),
				Math.round(y * dpr),
				tw,
				th
			);
		for (const r of rects) {
			if (r.level <= 0 || r.ink <= 0) continue; // an occluder only (e.g. the login lettering)
			// Light from the top left: the plate casts `1 + level` cells to the right and `level`
			// rows below, so a lifted plate (level 2) visibly stands higher than a page plate. A
			// landing plate casts from higher still (`lift`), settling as it lands.
			const level = r.level + r.lift;
			const cols = 1 + level;
			const rows = level;
			const dx = cols * cw;
			const dy = rows * ch;
			const ink = r.ink;
			ctx.globalAlpha = ink;
			ctx.fillStyle = colors.shadow;
			ctx.fillRect(
				Math.round(r.r * dpr),
				Math.round((r.t + dy) * dpr),
				Math.round(dx * dpr),
				Math.round((r.b - r.t) * dpr)
			);
			ctx.fillRect(
				Math.round((r.l + dx) * dpr),
				Math.round(r.b * dpr),
				Math.round((r.r - r.l) * dpr),
				Math.round(dy * dpr)
			);
			// Hachures on the footprint, anchored to the plate so they move with it, not the field:
			// dense next to the edge, thinning outward along the tonal ramp.
			for (let c = 0; c < cols; c++) {
				ctx.globalAlpha = ink * Math.min(1, cols - c) * (1 - Math.min(c, 3) * 0.22);
				const g = HACHURE_RAMP[Math.min(c, HACHURE_RAMP.length - 1)];
				for (let y = r.t + dy; y < r.b + dy - 1; y += ch) glyph(g, 0, r.r + c * cw, y);
			}
			for (let rr = 0; rr < rows; rr++) {
				ctx.globalAlpha = ink * Math.min(1, rows - rr) * (1 - Math.min(rr, 2) * 0.3);
				const g = HACHURE_RAMP[Math.min(rr, HACHURE_RAMP.length - 1)];
				for (let x = r.l + dx; x < r.r; x += cw) glyph(g, 0, x, r.b + rr * ch);
			}
			// Registration marks at the plate's three lit corners, as on a printed sheet.
			ctx.globalAlpha = 0.7 * ink;
			glyph(MARK, 1, r.l - cw * 1.5, r.t - ch);
			glyph(MARK, 1, r.r + cw * 0.5, r.t - ch);
			glyph(MARK, 1, r.l - cw * 1.5, r.b);
		}
		ctx.globalAlpha = 1;
	}

	function frame() {
		ctx.globalAlpha = 1;
		ctx.fillStyle = colors.ground;
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		const rects = plateRects();
		const root = scrollRoot();
		const scrollY = root ? root.scrollTop : 0;
		LAYERS.forEach((spec, i) => drawLayer(spec, atlases[i], rects, scrollY));
		drawHachures(rects);
	}

	function loop(now: number) {
		raf = requestAnimationFrame(loop);
		const dt = Math.min(0.1, (now - (last || now)) / 1000);
		last = now;
		time += dt;
		pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 3);
		pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 3);
		acc += dt;
		const minStep = w < 700 ? 1 / 24 : 1 / 30;
		if (acc < minStep) return;
		acc = 0;
		frame();
	}

	let pending = 0;
	const requestStill = () => {
		if (pending) return;
		pending = requestAnimationFrame(() => {
			pending = 0;
			frame();
		});
	};

	const onResize = () => {
		rebuild();
		if (opts.reducedMotion) requestStill();
	};
	const onPointer = (e: PointerEvent) => {
		if (e.pointerType !== 'mouse') return;
		pointer.tx = (e.clientX / w) * 2 - 1;
		pointer.ty = (e.clientY / h) * 2 - 1;
	};
	const start = () => {
		if (!raf && !opts.reducedMotion && !document.hidden) {
			last = 0;
			raf = requestAnimationFrame(loop);
		}
	};
	const stop = () => {
		cancelAnimationFrame(raf);
		raf = 0;
	};
	const onVisibility = () => (document.hidden ? stop() : start());
	const themeObserver = new MutationObserver(() => {
		rebuild();
		requestStill();
	});

	rebuild();
	// A deterministic, already-settled frame: the field never animates in from nothing.
	time = 40;
	frame();
	registry.invalidate = opts.reducedMotion ? requestStill : null;
	window.addEventListener('resize', onResize);
	document.addEventListener('visibilitychange', onVisibility);
	themeObserver.observe(document.documentElement, {
		attributes: true,
		attributeFilter: ['data-theme']
	});
	if (opts.reducedMotion) {
		// Plates still move under scroll, so their shadows must follow.
		window.addEventListener('scroll', requestStill, { capture: true, passive: true });
	} else {
		window.addEventListener('pointermove', onPointer, { passive: true });
		start();
	}
	// The webfont may land after the first frame; rebuild the atlases with it.
	document.fonts?.ready.then(() => {
		rebuild();
		frame();
	});

	return () => {
		stop();
		cancelAnimationFrame(pending);
		registry.invalidate = null;
		window.removeEventListener('resize', onResize);
		window.removeEventListener('scroll', requestStill, { capture: true });
		window.removeEventListener('pointermove', onPointer);
		document.removeEventListener('visibilitychange', onVisibility);
		themeObserver.disconnect();
	};
}
