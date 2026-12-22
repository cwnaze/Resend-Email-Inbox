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
import { spawn } from 'node:child_process';
import { createFakeR2 } from './fake-r2.mjs';
import { createFakeResend } from './fake-resend.mjs';
import net from 'node:net';
import {
	dbFile,
	devDir,
	envFilesPresent,
	localEnv,
	pidAlive,
	portsFile,
	readPortsRecord,
	resolvePorts,
	root
} from './env.mjs';

const args = process.argv.slice(2);
const ports = resolvePorts({ fromRecord: false });
const APP_PORT = ports.app;
const R2_PORT = ports.r2;
const RESEND_PORT = ports.resend;
const dev = devDir;

if (args.includes('--reset')) {
	fs.rmSync(dev, { recursive: true, force: true });
	console.log('Reset: removed .dev/');
}
const found = envFilesPresent();
if (found.length && !args.includes('--allow-env')) {
	console.error(
		`${found.join(', ')} exist${found.length === 1 ? 's' : ''}. Vite would load ${found.length === 1 ? 'its' : 'their'} values (possibly production credentials) next to the local fakes.\nMove ${found.length === 1 ? 'it' : 'them'} aside, or pass --allow-env if you know ${found.length === 1 ? 'it holds' : 'they hold'} nothing real.`
	);
	process.exit(1);
}
fs.mkdirSync(dev, { recursive: true });

// Seeded only once it has succeeded: drizzle-kit creates the db file before the seed runs, so the
// file's existence alone would skip the seed for good after a failed first start.
const seededMarker = path.join(dev, 'seeded');
const env = localEnv(ports, { createSecret: true });
const webhookSecret = env.RESEND_INBOUND_WEBHOOK_SECRET;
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

// A copy of the database before every push. `--force` approves whatever drizzle-kit plans, and
// it has planned a silent `DELETE FROM` before (a NOT NULL column added with `.default(false)`,
// see docs/notes/infrastructure.md). Five newest are kept in .dev/backups/.
if (fs.existsSync(dbFile)) {
	const backups = path.join(dev, 'backups');
	fs.mkdirSync(backups, { recursive: true });
	fs.copyFileSync(
		dbFile,
		path.join(backups, `local-${new Date().toISOString().replace(/[:.]/g, '-')}.db`)
	);
	const old = fs
		.readdirSync(backups)
		.filter((f) => /^local-.*\.db$/.test(f))
		.sort()
		.slice(0, -5);
	for (const f of old) fs.unlinkSync(path.join(backups, f));
}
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
// Recorded only once Vite answers on its port, and never over the record of another dev:local
// that is still alive: a second launch, failed or not, leaves the running one's record alone.
const appListening = () =>
	new Promise((ok) => {
		const s = net.connect(APP_PORT, '127.0.0.1');
		s.once('connect', () => (s.destroy(), ok(true)));
		s.once('error', () => ok(false));
	});
(async () => {
	for (let i = 0; i < 120 && app.exitCode === null; i++) {
		if (await appListening()) {
			const other = readPortsRecord();
			if (other && other.pid !== process.pid && pidAlive(other.pid))
				console.warn(
					`.dev/ports.json belongs to another running dev:local (pid ${other.pid}); left as is.`
				);
			else fs.writeFileSync(portsFile, JSON.stringify({ pid: process.pid, ...ports }));
			return;
		}
		await new Promise((r) => setTimeout(r, 500));
	}
})();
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
	try {
		if (JSON.parse(fs.readFileSync(portsFile, 'utf8')).pid === process.pid)
			fs.unlinkSync(portsFile);
	} catch {
		// no record, or another launch's: leave it
	}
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
