#!/usr/bin/env node
// `npm run dev:run -- <command> [args…]` (US-K01): runs one command with the local-dev
// environment, so a verify-*.mts script, the seeder or drizzle-kit works on .dev/local.db and
// the fakes instead of production. Their headers say `node --env-file=.env …`; on a machine
// with no real .env, or whenever production must not be touched, run them through this instead:
//
//   npm run dev:run -- npx tsx src/lib/server/db/verify-inbox-list.mts
//
// Scripts that reach R2 or Resend need `npm run dev:local` running (the fakes live there).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { dbFile, envFilesPresent, localEnv, resolvePorts, root } from './env.mjs';

if (process.platform === 'win32') {
	// Like dev:local itself (which spawns node_modules/.bin shims directly), macOS and Linux only.
	console.error('dev:run supports macOS and Linux; on Windows, run it under WSL.');
	process.exit(1);
}
const argv = process.argv.slice(2);
if (!argv.length) {
	console.error('Usage: npm run dev:run -- <command> [args…]');
	process.exit(2);
}
if (!fs.existsSync(dbFile)) {
	console.error('No local database yet: run `npm run dev:local` once first.');
	process.exit(1);
}
if (argv.some((a) => a.startsWith('--env-file'))) {
	console.error('Drop --env-file: dev:run supplies the local environment, and a .env may be real.');
	process.exit(1);
}
const found = envFilesPresent();
if (found.length)
	console.warn(
		`Note: ${found.join(', ')} present but not loaded; dev:run sets every variable itself.`
	);
let env;
try {
	env = localEnv(resolvePorts({ fromRecord: true }));
} catch (e) {
	console.error(`dev:run: ${e.message}`);
	process.exit(1);
}
const child = spawn(argv[0], argv.slice(1), {
	cwd: root,
	env,
	stdio: 'inherit'
});
child.on('error', (e) => {
	console.error(`dev:run: could not start ${argv[0]}: ${e.message}`);
	process.exit(127);
});
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => child.kill(sig));
child.on('exit', (code, sig) => process.exit(code ?? (sig ? 1 : 0)));
