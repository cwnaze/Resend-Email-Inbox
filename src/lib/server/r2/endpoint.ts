// Where the S3 client talks to (US-K01). Pure — no env import, no SDK — so the
// app, `seed-f03-demo.mts`, `set-cors.mts` and `verify.mts` all build the same
// endpoint, and bare `tsx` can load it by relative path.
//
// Production: Cloudflare R2 at `https://<account>.r2.cloudflarestorage.com`,
// virtual-hosted style. Local dev (`npm run dev:local`): `R2_ENDPOINT` names the
// in-repo fake R2 server (`scripts/dev-local/fake-r2.mjs`), path style.
//
// `R2_ENDPOINT` is honoured **only for loopback http(s)** — the request carries
// the R2 credentials, so a stray value in Vercel's settings must not be able to
// send them anywhere else. Anything else is refused loudly rather than ignored,
// so a misconfigured deploy fails at boot instead of quietly using the wrong store.

export type R2Endpoint = { endpoint: string; forcePathStyle: boolean };

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function r2Endpoint(
	accountId: string | undefined,
	override: string | undefined
): R2Endpoint {
	const raw = override?.trim();
	if (raw) {
		let url: URL;
		try {
			url = new URL(raw);
		} catch {
			throw new Error('R2_ENDPOINT is not a URL');
		}
		if (
			!/^https?:$/.test(url.protocol) ||
			!LOOPBACK.has(url.hostname) ||
			url.username ||
			url.password
		) {
			throw new Error(
				'R2_ENDPOINT may only point at this machine (http://127.0.0.1:<port>); unset it to use Cloudflare R2'
			);
		}
		return { endpoint: url.origin, forcePathStyle: true };
	}
	if (!accountId) throw new Error('R2_ACCOUNT_ID is not set');
	return { endpoint: `https://${accountId}.r2.cloudflarestorage.com`, forcePathStyle: false };
}
