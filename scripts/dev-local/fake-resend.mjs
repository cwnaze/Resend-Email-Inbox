// A fake Resend for local dev (US-K01). The Resend SDK reads RESEND_BASE_URL, so
// `npm run dev:local` points it here and nothing ever reaches api.resend.com.
// Never imported by the app.
//
// What the app calls (src/lib/server/email/resend.ts):
//   POST /emails                                      → recorded in .dev/resend/outbox.jsonl, never sent;
//                                                       a login code is printed to the terminal
//   GET  /emails/receiving                            → the delivered messages, newest first (no bodies)
//   GET  /emails/receiving/:id                        → a message delivered with /_deliver
//   GET  /emails/receiving/:id/attachments/:attId     → its metadata, with a download_url back here
// Dev-only endpoints (not Resend's):
//   GET  /_files/:emailId/:attId                      → attachment bytes (the download_url)
//   POST /_deliver                                    → "receive" a message: store it, then POST a
//                                                       Svix-signed email.received webhook to the app,
//                                                       exactly like Resend does (metadata only)
//   GET  /_outbox                                     → everything the app "sent"

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Webhook } from 'svix';

const json = (res, status, body) => {
	res.writeHead(status, { 'Content-Type': 'application/json' });
	res.end(JSON.stringify(body));
};
const notFound = (res) =>
	json(res, 404, { statusCode: 404, name: 'not_found', message: 'Email not found' });
const listOf = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(String);

export function createFakeResend({ dir, appUrl, webhookSecret, log = console.log }) {
	const inbound = path.join(dir, 'received');
	const files = path.join(dir, 'files');
	const outbox = path.join(dir, 'outbox.jsonl');
	fs.mkdirSync(inbound, { recursive: true });
	fs.mkdirSync(files, { recursive: true });
	const wh = new Webhook(webhookSecret);
	let base = '';

	const readReceived = (id) => {
		if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return null;
		try {
			return JSON.parse(fs.readFileSync(path.join(inbound, `${id}.json`), 'utf8'));
		} catch {
			return null;
		}
	};

	// Stores one inbound message the way Resend's retrieve endpoint returns it, then
	// fires the signed webhook. Returns the app's answer to the webhook.
	async function deliver(msg) {
		const id = crypto.randomUUID();
		const now = new Date();
		const from = String(msg.from || 'Someone <someone@example.com>');
		const to = listOf(msg.to).length ? listOf(msg.to) : ['casey@caseynazelrod.com'];
		const messageId = `<${id}@dev.local>`;
		const attachments = (msg.attachments || []).map((a) => {
			const attId = crypto.randomUUID();
			const bytes = Buffer.from(String(a.content_base64 || ''), 'base64');
			fs.mkdirSync(path.join(files, id), { recursive: true });
			fs.writeFileSync(path.join(files, id, attId), bytes);
			return {
				id: attId,
				filename: String(a.filename || 'file'),
				content_type: String(a.content_type || 'application/octet-stream'),
				content_disposition: 'attachment',
				content_id: null,
				size: bytes.length
			};
		});
		const headers = { from, to: to.join(', '), date: now.toUTCString(), 'message-id': messageId };
		if (msg.in_reply_to) headers['in-reply-to'] = String(msg.in_reply_to);
		if (msg.references) headers.references = String(msg.references);
		const record = {
			object: 'email',
			id,
			to,
			from: from.replace(/^.*<([^>]+)>.*$/, '$1'),
			created_at: now.toISOString(),
			subject: String(msg.subject ?? '(no subject)'),
			html: msg.html ?? null,
			text: msg.text ?? null,
			headers,
			bcc: [],
			cc: listOf(msg.cc),
			reply_to: listOf(msg.reply_to),
			message_id: messageId,
			attachments,
			raw: null
		};
		fs.writeFileSync(path.join(inbound, `${id}.json`), JSON.stringify(record, null, 2));

		const payload = JSON.stringify({
			type: 'email.received',
			created_at: now.toISOString(),
			data: {
				email_id: id,
				created_at: record.created_at,
				from: record.from,
				to,
				subject: record.subject,
				message_id: messageId,
				attachments: attachments.map(({ id: aid, filename, content_type }) => ({
					id: aid,
					filename,
					content_type
				}))
			}
		});
		const svixId = `msg_${crypto.randomBytes(12).toString('hex')}`;
		const signature = wh.sign(svixId, now, payload);
		const r = await fetch(`${appUrl}/api/webhooks/resend-inbound`, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				'svix-id': svixId,
				'svix-timestamp': String(Math.floor(now.getTime() / 1000)),
				'svix-signature': signature
			},
			body: payload
		});
		const answer = await r.text();
		log(`[fake-resend] delivered "${record.subject}" from ${from} → webhook ${r.status}`);
		return { id, message_id: messageId, webhook_status: r.status, webhook_body: answer };
	}

	const server = http.createServer((req, res) => {
		// Buffers joined once, then decoded: decoding chunk by chunk would split multibyte
		// UTF-8 characters that straddle a chunk boundary.
		const chunks = [];
		req.on('data', (c) => chunks.push(c));
		req.on('end', async () => {
			const raw = Buffer.concat(chunks).toString('utf8');
			const url = new URL(req.url, 'http://127.0.0.1');
			// Only callers on this machine, never a web page: a browser tab could otherwise inject
			// mail through /_deliver, or (by DNS rebinding) read login codes from /_outbox. The app's
			// server-side calls and the dev:deliver CLI send no Origin; any Host other than loopback
			// on this port is a rebinding attempt.
			const host = String(req.headers.host || '');
			if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(host) || req.headers.origin)
				return json(res, 403, {
					statusCode: 403,
					name: 'forbidden',
					message: 'local callers only'
				});
			const p = url.pathname.split('/').filter(Boolean);
			try {
				if (p[0] === '_deliver' && req.method === 'POST')
					return json(res, 200, await deliver(JSON.parse(raw || '{}')));
				if (p[0] === '_outbox' && req.method === 'GET') {
					const lines = fs.existsSync(outbox)
						? fs
								.readFileSync(outbox, 'utf8')
								.trim()
								.split('\n')
								.filter(Boolean)
								.map((l) => JSON.parse(l))
						: [];
					return json(res, 200, { data: lines.reverse() });
				}
				if (p[0] === '_files' && req.method === 'GET' && p.length === 3) {
					if (!p.slice(1).every((x) => /^[A-Za-z0-9_-]{1,128}$/.test(x))) return notFound(res);
					let bytes;
					try {
						bytes = fs.readFileSync(path.join(files, p[1], p[2]));
					} catch {
						return notFound(res);
					}
					res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
					return res.end(bytes);
				}

				// The Resend API surface: any bearer key is accepted (there is nothing to protect).
				if (!/^Bearer \S+/.test(String(req.headers.authorization || '')))
					return json(res, 401, {
						statusCode: 401,
						name: 'missing_api_key',
						message: 'Missing API key'
					});

				if (p[0] === 'emails' && p.length === 1 && req.method === 'POST') {
					const body = JSON.parse(raw || '{}');
					const id = crypto.randomUUID();
					const entry = {
						id,
						at: new Date().toISOString(),
						from: body.from,
						to: listOf(body.to),
						cc: listOf(body.cc),
						bcc: listOf(body.bcc),
						reply_to: listOf(body.reply_to),
						subject: body.subject,
						text: body.text,
						headers: body.headers,
						attachments: (body.attachments || []).map((a) => ({
							filename: a.filename,
							bytes: a.content
								? Buffer.from(a.content, typeof a.content === 'string' ? 'base64' : undefined)
										.length
								: 0
						}))
					};
					fs.appendFileSync(outbox, `${JSON.stringify(entry)}\n`);
					const code =
						body.subject === 'Your login code' && String(body.text || '').match(/\b(\d{6})\b/)?.[1];
					if (code)
						log(
							`\n  ┌──────────────────────────────┐\n  │  Login code:  ${code}         │\n  └──────────────────────────────┘\n`
						);
					else
						log(
							`[fake-resend] "sent" "${body.subject}" from ${body.from} to ${entry.to.join(', ')} (recorded in .dev/resend/outbox.jsonl, not sent)`
						);
					return json(res, 200, { id });
				}
				if (p[0] === 'emails' && p[1] === 'receiving' && p.length === 2 && req.method === 'GET') {
					// The list, newest first and without bodies, as Resend's list endpoint returns it.
					const all = fs.existsSync(inbound)
						? fs
								.readdirSync(inbound)
								.filter((f) => f.endsWith('.json'))
								.map((f) => readReceived(f.slice(0, -5)))
								.filter(Boolean)
						: [];
					all.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
					return json(res, 200, {
						object: 'list',
						has_more: false,
						data: all.map((rec) => {
							const meta = { ...rec };
							delete meta.html;
							delete meta.text;
							delete meta.headers;
							return meta;
						})
					});
				}
				if (p[0] === 'emails' && p[1] === 'receiving' && req.method === 'GET') {
					const rec = p[2] && readReceived(p[2]);
					if (!rec) return notFound(res);
					if (p.length === 3) return json(res, 200, rec);
					if (p[3] === 'attachments' && p.length === 4)
						return json(res, 200, {
							object: 'list',
							has_more: false,
							data: rec.attachments.map((a) => ({
								...a,
								download_url: `${base}/_files/${rec.id}/${a.id}`,
								expires_at: new Date(Date.now() + 3600000).toISOString()
							}))
						});
					if (p[3] === 'attachments' && p.length === 5) {
						const a = rec.attachments.find((x) => x.id === p[4]);
						if (!a) return notFound(res);
						return json(res, 200, {
							object: 'attachment',
							...a,
							download_url: `${base}/_files/${rec.id}/${a.id}`,
							expires_at: new Date(Date.now() + 3600000).toISOString()
						});
					}
				}
				return notFound(res);
			} catch (e) {
				if (res.headersSent) return res.end();
				return json(res, 500, { statusCode: 500, name: 'internal_error', message: e.message });
			}
		});
	});
	server.on('listening', () => {
		const a = server.address();
		base = `http://127.0.0.1:${a.port}`;
	});
	server.deliver = deliver;
	return server;
}
