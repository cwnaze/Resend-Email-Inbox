// The environment every local-dev process gets (US-K01): `npm run dev:local` for the app and
// `npm run dev:run -- <command>` for a script (a verify-*.mts, the seeder, drizzle-kit).
// Every value is local: the .dev/local.db file, the fakes on loopback, a generated webhook secret.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const devDir = path.join(root, '.dev');
export const portsFile = path.join(devDir, 'ports.json');
// The launcher takes its ports from the shell (APP_PORT / FAKE_R2_PORT / FAKE_RESEND_PORT) and
// records them in .dev/ports.json; `dev:run` reads that record, so a script always talks to
// the dev:local that is actually running, whatever its own shell says.
// The record counts only while the dev:local that wrote it is alive and every port is a number;
// otherwise the shell's values (or the defaults) apply, as they would for a fresh launch.
export function resolvePorts({ fromRecord }) {
	if (fromRecord) {
		const rec = readPortsRecord();
		if (rec) return { app: rec.app, r2: rec.r2, resend: rec.resend };
	}
	return {
		app: Number(process.env.APP_PORT || 5173),
		r2: Number(process.env.FAKE_R2_PORT || 9810),
		resend: Number(process.env.FAKE_RESEND_PORT || 9820)
	};
}
// Alive and ours: EPERM means the pid now belongs to another user's process, so it isn't ours.
export function pidAlive(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}
export function readPortsRecord() {
	let rec;
	try {
		rec = JSON.parse(fs.readFileSync(portsFile, 'utf8'));
	} catch {
		return null;
	}
	const valid = ['app', 'r2', 'resend'].every(
		(k) => Number.isInteger(rec?.[k]) && rec[k] > 0 && rec[k] < 65536
	);
	if (!valid || !Number.isInteger(rec.pid)) return null;
	return pidAlive(rec.pid) ? rec : null;
}
export const isLoopbackUrl = (u) => {
	try {
		return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(u).hostname);
	} catch {
		return false;
	}
};
export const dbFile = path.join(devDir, 'local.db');

// Every env file Vite/SvelteKit (and `node --env-file`) may load next to these values.
export const ENV_FILES = ['.env', '.env.local', '.env.development', '.env.development.local'];
export const envFilesPresent = () => ENV_FILES.filter((f) => fs.existsSync(path.join(root, f)));

// Only the launcher creates the secret. Anyone else (dev:run) reads the one the running app and
// fake Resend already hold, so a missing file is an error, never a fresh secret they don't know.
export function webhookSecret({ create = false } = {}) {
	const f = path.join(devDir, 'webhook-secret');
	if (!create && !fs.existsSync(f))
		throw new Error('No .dev/webhook-secret: start `npm run dev:local` first.');
	fs.mkdirSync(devDir, { recursive: true });
	if (!fs.existsSync(f))
		fs.writeFileSync(f, `whsec_${crypto.randomBytes(24).toString('base64')}`, { mode: 0o600 });
	return fs.readFileSync(f, 'utf8').trim();
}

// A child inherits the whole shell (PATH, proxies, CA certs, PUBLIC_*/VITE_* flags, version
// managers, the scripts' VERIFY_* knobs) minus anything that could reach a real service: every
// variable in the app's own namespaces is dropped and then set to a local value below, cloud
// credentials are dropped. (NODE_OPTIONS can't smuggle in a .env: Node refuses --env-file there.)
const DROP =
	/^(TURSO_|LIBSQL_|DATABASE_URL$|R2_|AWS_|CLOUDFLARE_|CF_|RESEND_|SVIX_|AUTH_|CONTACT_|INBOX_|APP_ORIGIN$|VERCEL|GOOGLE_APPLICATION_CREDENTIALS$)/;

export function localEnv(ports, { createSecret = false } = {}) {
	const inherited = Object.fromEntries(Object.entries(process.env).filter(([k]) => !DROP.test(k)));
	return {
		...inherited,
		// A real file URL, so a checkout path with spaces, '#' or '%' still names the right file.
		TURSO_DATABASE_URL: pathToFileURL(dbFile).href,
		TURSO_AUTH_TOKEN: 'local-dev',
		R2_ACCOUNT_ID: 'local-dev',
		R2_ACCESS_KEY_ID: 'local-dev',
		R2_SECRET_ACCESS_KEY: 'local-dev-secret',
		R2_BUCKET_NAME: 'inbox-dev',
		R2_ENDPOINT: `http://127.0.0.1:${ports.r2}`,
		RESEND_API_KEY: 're_local_dev',
		RESEND_BASE_URL: `http://127.0.0.1:${ports.resend}`,
		AUTH_RECIPIENT_EMAIL: 'owner@localhost.test',
		// The inbox's own address (lib/server/mail-identity.ts). The seeded demo mail is addressed
		// to owner@example.com, so local replies and Reply-all treat it as "me".
		INBOX_EMAIL: 'owner@example.com',
		INBOX_NAME: 'Local Owner',
		// Where scripts reach the local app (verify-inbound-webhook.mts). A shell value is honored
		// only when it is loopback: an exported production URL must never receive a local run.
		WEBHOOK_BASE_URL: isLoopbackUrl(process.env.WEBHOOK_BASE_URL)
			? process.env.WEBHOOK_BASE_URL
			: `http://127.0.0.1:${ports.app}`,
		RESEND_INBOUND_WEBHOOK_SECRET: webhookSecret({ create: createSecret }),
		CONTACT_ALLOWED_ORIGINS: `http://localhost:${ports.app},http://127.0.0.1:${ports.app}`
	};
}
