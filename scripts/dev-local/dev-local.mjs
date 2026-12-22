#!/usr/bin/env node
// `npm run dev:local` (US-K01): the whole app on this machine with no real credentials.
//
// - Database: a local libSQL file, .dev/local.db (schema pushed with drizzle-kit, demo seeded once).
// - R2: the in-repo fake on 127.0.0.1 (fake-r2.mjs), reached through R2_ENDPOINT.
// - Resend: the in-repo fake (fake-resend.mjs), reached through RESEND_BASE_URL. Login codes
//   are printed here; sent mail is recorded, never sent; `npm run dev:deliver` "receives" mail.
// - The webhook secret is generated once into .dev/webhook-secret.
//
// Everything lives under .dev/ (gitignored). `npm run dev:local -- --reset` starts over.
// Nothing here can reach production: every URL is loopback, and a real .env is refused
// unless --allow-env is passed (Vite would otherwise load its values alongside these).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createFakeR2 } from './fake-r2.mjs';
import { createFakeResend } from './fake-resend.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dev = path.join(root, '.dev');
const args = process.argv.slice(2);
const APP_PORT = Number(process.env.APP_PORT || 5173);
const R2_PORT = Number(process.env.FAKE_R2_PORT || 9810);
const RESEND_PORT = Number(process.env.FAKE_RESEND_PORT || 9820);

if (args.includes('--reset')) {
	fs.rmSync(dev, { recursive: true, force: true });
	console.log('Reset: removed .dev/');
}
// Every env file Vite/SvelteKit loads in dev mode. Any of them can hold real credentials.
const ENV_FILES = ['.env', '.env.local', '.env.development', '.env.development.local'];
const found = ENV_FILES.filter((f) => fs.existsSync(path.join(root, f)));
if (found.length && !args.includes('--allow-env')) {
	console.error(
		`${found.join(', ')} exist${found.length === 1 ? 's' : ''}. Vite would load ${found.length === 1 ? 'its' : 'their'} values (possibly production credentials) next to the local fakes.\nMove ${found.length === 1 ? 'it' : 'them'} aside, or pass --allow-env if you know ${found.length === 1 ? 'it holds' : 'they hold'} nothing real.`
	);
	process.exit(1);
}
fs.mkdirSync(dev, { recursive: true });

const secretFile = path.join(dev, 'webhook-secret');
if (!fs.existsSync(secretFile))
	fs.writeFileSync(secretFile, `whsec_${crypto.randomBytes(24).toString('base64')}`, {
		mode: 0o600
	});
const webhookSecret = fs.readFileSync(secretFile, 'utf8').trim();

const dbFile = path.join(dev, 'local.db');
// Seeded only once it has succeeded: drizzle-kit creates the db file before the seed runs, so the
// file's existence alone would skip the seed for good after a failed first start.
const seededMarker = path.join(dev, 'seeded');
const env = {
	...process.env,
	// A real file URL, so a checkout path with spaces, '#' or '%' still names the right file.
	TURSO_DATABASE_URL: pathToFileURL(dbFile).href,
	TURSO_AUTH_TOKEN: 'local-dev',
	R2_ACCOUNT_ID: 'local-dev',
	R2_ACCESS_KEY_ID: 'local-dev',
	R2_SECRET_ACCESS_KEY: 'local-dev-secret',
	R2_BUCKET_NAME: 'inbox-dev',
	R2_ENDPOINT: `http://127.0.0.1:${R2_PORT}`,
	RESEND_API_KEY: 're_local_dev',
	RESEND_BASE_URL: `http://127.0.0.1:${RESEND_PORT}`,
	AUTH_RECIPIENT_EMAIL: 'casey@localhost.test',
	RESEND_INBOUND_WEBHOOK_SECRET: webhookSecret,
	CONTACT_ALLOWED_ORIGINS: `http://localhost:${APP_PORT},http://127.0.0.1:${APP_PORT}`
};
const bin = (name) => path.join(root, 'node_modules', '.bin', name);
// Async on purpose: the fakes answer from this process's event loop, and the seed uploads to
// the fake R2, so a blocking spawnSync here would deadlock.
const run = (cmd, argv, label) =>
	new Promise((ok) => {
		const c = spawn(cmd, argv, { cwd: root, env, stdio: 'inherit' });
		const t = setTimeout(() => c.kill('SIGKILL'), 180000);
		c.on('exit', (code, sig) => {
			clearTimeout(t);
			if (code !== 0) {
				console.error(`${label} failed (exit ${code ?? sig}).`);
				r2.close();
				resend.close();
				process.exit(1);
			}
			ok();
		});
	});

// The fakes run in this process, so they stop when it does.
const r2 = createFakeR2({ dir: path.join(dev, 'r2'), appPort: APP_PORT });
const resend = createFakeResend({
	dir: path.join(dev, 'resend'),
	appUrl: `http://127.0.0.1:${APP_PORT}`,
	webhookSecret
});
await new Promise((ok, no) => r2.once('error', no).listen(R2_PORT, '127.0.0.1', ok));
await new Promise((ok, no) => resend.once('error', no).listen(RESEND_PORT, '127.0.0.1', ok));

await run(bin('drizzle-kit'), ['push', '--force'], 'Schema push');
if (!fs.existsSync(seededMarker)) {
	await run(bin('tsx'), ['src/lib/server/db/seed-f03-demo.mts'], 'Demo seed');
	fs.writeFileSync(seededMarker, new Date().toISOString());
}

const app = spawn(
	bin('vite'),
	['dev', '--host', '127.0.0.1', '--port', String(APP_PORT), '--strictPort'],
	{
		cwd: root,
		env,
		stdio: 'inherit'
	}
);
console.log(`
  Local inbox:  http://localhost:${APP_PORT}
  Sign in:      press "Send me a code"; the code is printed here (the seeded demo code 123456 also works once)
  Receive mail: npm run dev:deliver -- --from "Ana <ana@example.com>" --subject "Hello" --text "Hi!"
  Sent mail:    recorded in .dev/resend/outbox.jsonl (nothing leaves this machine)
`);

let stopping = false;
const stop = (code = 0) => {
	if (stopping) return;
	stopping = true;
	app.kill('SIGTERM');
	setTimeout(() => app.kill('SIGKILL'), 3000).unref();
	r2.close();
	resend.close();
	process.exitCode = code;
};
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => stop(0));
// However this process ends, Vite goes with it, so it never holds the port as an orphan.
process.on('exit', () => {
	if (app.exitCode === null && app.signalCode === null) app.kill('SIGKILL');
});
process.on('uncaughtException', (e) => {
	console.error('dev:local crashed:', e);
	stop(1);
	setTimeout(() => process.exit(1), 50);
});
app.on('exit', (code) => {
	stop(code ?? 0);
	setTimeout(() => process.exit(code ?? 0), 50);
});
