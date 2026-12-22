// The environment every local-dev process gets (US-K01): `npm run dev:local` for the app and
// `npm run dev:run -- <command>` for a script (a verify-*.mts, the seeder, drizzle-kit).
// Every value is local: the .dev/local.db file, the fakes on loopback, a generated webhook secret.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const devDir = path.join(root, '.dev');
export const ports = {
	app: Number(process.env.APP_PORT || 5173),
	r2: Number(process.env.FAKE_R2_PORT || 9810),
	resend: Number(process.env.FAKE_RESEND_PORT || 9820)
};
export const dbFile = path.join(devDir, 'local.db');

// Every env file Vite/SvelteKit (and `node --env-file`) may load next to these values.
export const ENV_FILES = ['.env', '.env.local', '.env.development', '.env.development.local'];
export const envFilesPresent = () => ENV_FILES.filter((f) => fs.existsSync(path.join(root, f)));

export function webhookSecret() {
	const f = path.join(devDir, 'webhook-secret');
	fs.mkdirSync(devDir, { recursive: true });
	if (!fs.existsSync(f))
		fs.writeFileSync(f, `whsec_${crypto.randomBytes(24).toString('base64')}`, { mode: 0o600 });
	return fs.readFileSync(f, 'utf8').trim();
}

// What a child may inherit from the shell: what a process needs to run on this machine (paths,
// locale, proxy and CA settings), the dev-only knobs the scripts document (VERIFY_*,
// WEBHOOK_BASE_URL, DEBUG), and nothing that could point it at a real service. NODE_OPTIONS can
// carry --env-file, and a production variable not overridden below would otherwise ride along.
// Pass anything else explicitly: `npm run dev:run -- env NAME=value <command>`.
const INHERIT =
	/^(PATH|HOME|USER|LOGNAME|SHELL|TMPDIR|TEMP|TMP|TERM|COLORTERM|FORCE_COLOR|NO_COLOR|LANG|LC_\w+|TZ|CI|XDG_\w+|DEBUG|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR|(HTTPS?|NO|ALL)_PROXY|(https?|no|all)_proxy|VERIFY_\w+|WEBHOOK_BASE_URL|ORIGIN|BODY_SIZE_LIMIT|PROTOCOL_HEADER|HOST_HEADER|SystemRoot|SYSTEMROOT|ComSpec|COMSPEC|PATHEXT|WINDIR|APPDATA|LOCALAPPDATA|USERPROFILE|npm_\w+)$/;

export function localEnv() {
	const inherited = Object.fromEntries(
		Object.entries(process.env).filter(
			([k]) => INHERIT.test(k) && !/^npm_config_.*(token|auth)/i.test(k)
		)
	);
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
		AUTH_RECIPIENT_EMAIL: 'casey@localhost.test',
		// Where scripts reach the local app (verify-inbound-webhook.mts); a shell value wins.
		WEBHOOK_BASE_URL: process.env.WEBHOOK_BASE_URL || `http://127.0.0.1:${ports.app}`,
		RESEND_INBOUND_WEBHOOK_SECRET: webhookSecret(),
		CONTACT_ALLOWED_ORIGINS: `http://localhost:${ports.app},http://127.0.0.1:${ports.app}`
	};
}
