/**
 * A 5-row block font drawn in `#`, for the big ASCII lettering (BigAscii.svelte). Glyphs vary in
 * width; three blank columns separate letters, so a letter's extrusion never lands on the next one. Unknown characters render as a space.
 */
const RAW: Record<string, string[]> = {
	A: [' ### ', '#   #', '#####', '#   #', '#   #'],
	B: ['#### ', '#   #', '#### ', '#   #', '#### '],
	C: [' ####', '#    ', '#    ', '#    ', ' ####'],
	D: ['#### ', '#   #', '#   #', '#   #', '#### '],
	E: ['#####', '#    ', '#### ', '#    ', '#####'],
	F: ['#####', '#    ', '#### ', '#    ', '#    '],
	G: [' ####', '#    ', '#  ##', '#   #', ' ### '],
	H: ['#   #', '#   #', '#####', '#   #', '#   #'],
	I: ['###', ' # ', ' # ', ' # ', '###'],
	J: ['  ###', '    #', '    #', '#   #', ' ### '],
	K: ['#   #', '#  # ', '###  ', '#  # ', '#   #'],
	L: ['#    ', '#    ', '#    ', '#    ', '#####'],
	M: ['#   #', '## ##', '# # #', '#   #', '#   #'],
	N: ['#   #', '##  #', '# # #', '#  ##', '#   #'],
	O: [' ### ', '#   #', '#   #', '#   #', ' ### '],
	P: ['#### ', '#   #', '#### ', '#    ', '#    '],
	Q: [' ### ', '#   #', '# # #', '#  # ', ' ## #'],
	R: ['#### ', '#   #', '#### ', '#  # ', '#   #'],
	S: [' ####', '#    ', ' ### ', '    #', '#### '],
	T: ['#####', '  #  ', '  #  ', '  #  ', '  #  '],
	U: ['#   #', '#   #', '#   #', '#   #', ' ### '],
	V: ['#   #', '#   #', '#   #', ' # # ', '  #  '],
	W: ['#   #', '#   #', '# # #', '## ##', '#   #'],
	X: ['#   #', ' # # ', '  #  ', ' # # ', '#   #'],
	Y: ['#   #', ' # # ', '  #  ', '  #  ', '  #  '],
	Z: ['#####', '   # ', '  #  ', ' #   ', '#####'],
	'0': [' ### ', '#  ##', '# # #', '##  #', ' ### '],
	'1': [' ## ', '# # ', '  # ', '  # ', '####'],
	'2': ['#### ', '    #', ' ### ', '#    ', '#####'],
	'3': ['#### ', '    #', ' ### ', '    #', '#### '],
	'4': ['#   #', '#   #', '#####', '    #', '    #'],
	'5': ['#####', '#    ', '#### ', '    #', '#### '],
	'6': [' ### ', '#    ', '#### ', '#   #', ' ### '],
	'7': ['#####', '    #', '   # ', '  #  ', '  #  '],
	'8': [' ### ', '#   #', ' ### ', '#   #', ' ### '],
	'9': [' ### ', '#   #', ' ####', '    #', ' ### '],
	'/': ['    #', '   # ', '  #  ', ' #   ', '#    '],
	'-': ['    ', '    ', '####', '    ', '    '],
	'.': [' ', ' ', ' ', ' ', '#'],
	'!': ['#', '#', '#', ' ', '#'],
	'?': ['#### ', '    #', '  ## ', '     ', '  #  '],
	' ': ['  ', '  ', '  ', '  ', '  ']
};

export const ROWS = 5;

/** The lettering as a boolean bitmap, ROWS tall. */
export function rasterize(text: string): boolean[][] {
	const rows: boolean[][] = Array.from({ length: ROWS }, () => []);
	[...text.toUpperCase()].forEach((ch, i) => {
		const g = RAW[ch] ?? RAW[' '];
		const width = Math.max(...g.map((r) => r.length));
		for (let r = 0; r < ROWS; r++) {
			if (i > 0) rows[r].push(false, false, false);
			for (let c = 0; c < width; c++) rows[r].push(g[r][c] === '#');
		}
	});
	return rows;
}

/**
 * The lettering extruded down and to the right by `depth` steps: one string per layer, back to
 * front (deepest step first, the face last), each the same size, spaces where the layer is empty.
 * Overlaid, the layers read as letters standing on terraces.
 */
export function extrude(text: string, depth: number, glyphs: { face: string; steps: string[] }) {
	const bmp = rasterize(text);
	const width = bmp[0].length + depth;
	const height = ROWS + depth;
	const layer = (dx: number, ch: string, mask?: (x: number, y: number) => boolean) => {
		const lines: string[] = [];
		for (let y = 0; y < height; y++) {
			let line = '';
			for (let x = 0; x < width; x++) {
				const sy = y - dx;
				const sx = x - dx;
				const on = sy >= 0 && sy < ROWS && sx >= 0 && sx < bmp[0].length && bmp[sy][sx];
				line += on && (!mask || mask(x, y)) ? ch : ' ';
			}
			lines.push(line.replace(/\s+$/, ''));
		}
		return lines.join('\n');
	};
	// A step only shows where nothing nearer covers it.
	const covered = (x: number, y: number, upTo: number) => {
		for (let d = 0; d < upTo; d++) {
			const sy = y - d;
			const sx = x - d;
			if (sy >= 0 && sy < ROWS && sx >= 0 && sx < bmp[0].length && bmp[sy][sx]) return true;
		}
		return false;
	};
	const steps = [];
	for (let d = depth; d >= 1; d--) {
		steps.push(layer(d, glyphs.steps[d - 1] ?? '.', (x, y) => !covered(x, y, d)));
	}
	return { layers: [...steps, layer(0, glyphs.face)], cols: width, rows: height };
}
