// A fake Cloudflare R2 for local dev (US-K01): just the S3 calls this app makes, on
// 127.0.0.1, with no dependencies. Never imported by the app; started by
// `npm run dev:local` (scripts/dev-local/dev-local.mjs), which points the app at it
// through R2_ENDPOINT (src/lib/server/r2/endpoint.ts, loopback only).
//
// Path style: PUT/GET/HEAD/DELETE /<bucket>/<key>, GET/PUT /<bucket>?cors.
// Presigned URLs work because their query string is simply accepted: this fake
// does NOT check signatures or expiry, so a signing bug only shows up against real
// R2 (`npx tsx src/lib/server/r2/verify.mts` with real credentials). GET honours
// response-content-disposition / response-content-type like R2 does. Browser
// requests from the local app's origin get CORS headers, standing in for the bucket's
// hand-applied CORS policy (docs/notes/infrastructure.md).
//
// Objects live in .dev/r2/<bucket>/<sha256(key)>.bin with a .json sidecar holding the key.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const xml = (code, message) =>
	`<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${message}</Message></Error>`;
// Only the local app's own page may call from a browser (its presigned uploads): any other
// page, even one on another localhost port, is refused, since this fake checks no signatures.
const appOrigin = (o, appPort) => {
	try {
		const u = new URL(o);
		return (
			['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) &&
			u.port === String(appPort) &&
			u.protocol === 'http:'
		);
	} catch {
		return false;
	}
};

// Bodies the SDK streams arrive aws-chunked: "<hex>[;chunk-signature=…]\r\n<data>\r\n…0\r\n<trailers>\r\n\r\n".
export function decodeAwsChunked(buf) {
	const out = [];
	let i = 0;
	while (i < buf.length) {
		const eol = buf.indexOf('\r\n', i);
		if (eol < 0) break;
		const size = parseInt(buf.subarray(i, eol).toString('latin1').split(';')[0], 16);
		if (!Number.isFinite(size)) break;
		if (size === 0) break;
		out.push(buf.subarray(eol + 2, eol + 2 + size));
		i = eol + 2 + size + 2;
	}
	return Buffer.concat(out);
}

export function createFakeR2({ dir, appPort = 5173 }) {
	// A fixed-length name per key (sha256), so a long key can never exceed the filesystem's
	// 255-byte filename limit; the key itself is kept in the .json sidecar.
	const objectPath = (bucket, key) =>
		path.join(dir, bucket, crypto.createHash('sha256').update(key, 'utf8').digest('hex'));
	const corsPath = (bucket) => path.join(dir, bucket, '_cors.xml');

	return http.createServer((req, res) => {
		const chunks = [];
		req.on('data', (c) => chunks.push(c));
		req.on('end', () => {
			try {
				handle();
			} catch (e) {
				// Never let one bad request take down the process that hosts both fakes.
				if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/xml' });
				res.end(xml('InternalError', String(e?.message || e)));
			}
		});
		const handle = () => {
			const origin = req.headers.origin;
			const cors =
				origin && appOrigin(origin, appPort)
					? {
							'Access-Control-Allow-Origin': origin,
							'Access-Control-Allow-Methods': 'GET, PUT, HEAD',
							'Access-Control-Allow-Headers':
								req.headers['access-control-request-headers'] || 'content-type',
							'Access-Control-Expose-Headers': 'ETag',
							'Access-Control-Max-Age': '600',
							Vary: 'Origin'
						}
					: {};
			const send = (status, body = '', headers = {}) => {
				res.writeHead(status, { ...cors, ...headers });
				res.end(body);
			};
			const fail = (status, code, message) =>
				send(status, req.method === 'HEAD' ? '' : xml(code, message), {
					'Content-Type': 'application/xml'
				});

			// Loopback Host only: a page that DNS-rebinds its own name to 127.0.0.1 sends its own
			// Host, and must not read or overwrite objects. Only the local app's Origin is allowed (the
			// browser's presigned uploads come from the local app).
			if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(String(req.headers.host || '')))
				return fail(403, 'AccessDenied', 'local callers only');
			if (origin && !appOrigin(origin, appPort))
				return fail(403, 'AccessDenied', 'cross-site request');

			if (req.method === 'OPTIONS')
				return send(origin && cors['Access-Control-Allow-Origin'] ? 200 : 403);

			const url = new URL(req.url, 'http://127.0.0.1');
			const parts = url.pathname.split('/').filter(Boolean);
			let bucket, key;
			try {
				bucket = decodeURIComponent(parts[0] || '');
				key = parts.slice(1).map(decodeURIComponent).join('/');
			} catch {
				return fail(400, 'InvalidURI', 'bad percent-encoding');
			}
			// S3's own rule (3-63 chars, starts and ends alphanumeric, no "..") keeps "." and ".."
			// from ever naming a folder outside the store.
			if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || bucket.includes('..'))
				return fail(400, 'InvalidBucketName', 'bad bucket');

			if (url.searchParams.has('cors')) {
				if (req.method === 'PUT') {
					fs.mkdirSync(path.join(dir, bucket), { recursive: true });
					fs.writeFileSync(corsPath(bucket), Buffer.concat(chunks));
					return send(200);
				}
				if (req.method === 'GET') {
					try {
						return send(200, fs.readFileSync(corsPath(bucket)), {
							'Content-Type': 'application/xml'
						});
					} catch {
						return fail(404, 'NoSuchCORSConfiguration', 'no CORS configuration');
					}
				}
				return fail(405, 'MethodNotAllowed', 'cors: GET or PUT');
			}
			if (!key) return fail(400, 'InvalidRequest', 'object key required');
			const file = objectPath(bucket, key);
			if (!path.resolve(file).startsWith(path.resolve(dir) + path.sep))
				return fail(400, 'InvalidRequest', 'outside the store');

			switch (req.method) {
				case 'PUT': {
					let body = Buffer.concat(chunks);
					const enc = String(req.headers['content-encoding'] || '');
					if (
						enc.includes('aws-chunked') ||
						String(req.headers['x-amz-content-sha256'] || '').startsWith('STREAMING-')
					)
						body = decodeAwsChunked(body);
					const etag = `"${crypto.createHash('md5').update(body).digest('hex')}"`;
					fs.mkdirSync(path.dirname(file), { recursive: true });
					fs.writeFileSync(`${file}.bin`, body);
					const contentType =
						req.headers['content-type'] ||
						url.searchParams.get('Content-Type') ||
						'application/octet-stream';
					fs.writeFileSync(
						`${file}.json`,
						JSON.stringify({
							key,
							contentType,
							etag,
							size: body.length,
							modified: new Date().toUTCString()
						})
					);
					return send(200, '', { ETag: etag });
				}
				case 'GET':
				case 'HEAD': {
					let meta;
					try {
						meta = JSON.parse(fs.readFileSync(`${file}.json`, 'utf8'));
					} catch {
						return fail(404, 'NoSuchKey', 'The specified key does not exist.');
					}
					const headers = {
						'Content-Type': url.searchParams.get('response-content-type') || meta.contentType,
						'Content-Length': String(meta.size),
						ETag: meta.etag,
						'Last-Modified': meta.modified
					};
					const disp = url.searchParams.get('response-content-disposition');
					if (disp) headers['Content-Disposition'] = disp;
					if (req.method === 'HEAD') return send(200, '', headers);
					return send(200, fs.readFileSync(`${file}.bin`), headers);
				}
				case 'DELETE':
					fs.rmSync(`${file}.bin`, { force: true });
					fs.rmSync(`${file}.json`, { force: true });
					return send(204);
				default:
					return fail(405, 'MethodNotAllowed', req.method);
			}
		};
	});
}
