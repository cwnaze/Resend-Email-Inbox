import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// A Vercel build refuses to ship without a usable INBOX_EMAIL (src/lib/server/mail-identity.ts).
// Every sender address derives from it, login codes included, so a deploy missing it would lock
// the owner out; failing the build leaves the last working deployment live instead. Only on
// Vercel (VERCEL=1): local builds, CI and fresh clones must still build with no settings.
if (process.env.VERCEL) {
	const inbox = process.env.INBOX_EMAIL?.trim() ?? '';
	if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(inbox)) {
		throw new Error(
			'INBOX_EMAIL must be set in the Vercel project (e.g. you@yourdomain.com): login codes, ' +
				'outbound mail and the contact form all derive their addresses from it.'
		);
	}
}

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({ runtime: 'nodejs22.x' })
		})
	]
});
