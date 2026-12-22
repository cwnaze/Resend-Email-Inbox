/**
 * 3D gradient noise (Perlin's improved noise), deterministic from a fixed permutation. Pure and
 * allocation-free per call: the contour field evaluates it tens of thousands of times a frame.
 */

const PERM = new Uint8Array(512);
{
	// A fixed shuffle (xorshift from a constant seed), so the terrain is the same on every load.
	const p = Array.from({ length: 256 }, (_, i) => i);
	let s = 0x9e3779b9;
	for (let i = 255; i > 0; i--) {
		s ^= s << 13;
		s ^= s >>> 17;
		s ^= s << 5;
		const j = (s >>> 0) % (i + 1);
		[p[i], p[j]] = [p[j], p[i]];
	}
	for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + t * (b - a);

function grad(hash: number, x: number, y: number, z: number) {
	const h = hash & 15;
	const u = h < 8 ? x : y;
	const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
	return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
}

/** Noise in roughly [-1, 1]. */
export function noise3(x: number, y: number, z: number): number {
	const xi = Math.floor(x);
	const yi = Math.floor(y);
	const zi = Math.floor(z);
	const X = xi & 255;
	const Y = yi & 255;
	const Z = zi & 255;
	x -= xi;
	y -= yi;
	z -= zi;
	const u = fade(x);
	const v = fade(y);
	const w = fade(z);
	const A = PERM[X] + Y;
	const AA = PERM[A] + Z;
	const AB = PERM[A + 1] + Z;
	const B = PERM[X + 1] + Y;
	const BA = PERM[B] + Z;
	const BB = PERM[B + 1] + Z;
	return lerp(
		lerp(
			lerp(grad(PERM[AA], x, y, z), grad(PERM[BA], x - 1, y, z), u),
			lerp(grad(PERM[AB], x, y - 1, z), grad(PERM[BB], x - 1, y - 1, z), u),
			v
		),
		lerp(
			lerp(grad(PERM[AA + 1], x, y, z - 1), grad(PERM[BA + 1], x - 1, y, z - 1), u),
			lerp(grad(PERM[AB + 1], x, y - 1, z - 1), grad(PERM[BB + 1], x - 1, y - 1, z - 1), u),
			v
		),
		w
	);
}
