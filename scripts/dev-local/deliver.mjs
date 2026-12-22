#!/usr/bin/env node
// `npm run dev:deliver -- …` (US-K01): "receive" an email in the local inbox. Asks the fake
// Resend (started by `npm run dev:local`) to store it and fire a signed email.received webhook
// at the app, the same path a real delivery takes.
//
//   --from "Ana <ana@example.com>"   --to casey@caseynazelrod.com   --cc a@x.co,b@y.co
//   --subject "Hello"   --text "Body"   --html "<p>Body</p>"   --attach ./file.pdf (repeatable)
//   --in-reply-to "<id@host>"   (thread it onto an existing message)

import fs from 'node:fs';
import path from 'node:path';
import { resolvePorts } from './env.mjs';

const argv = process.argv.slice(2);
const opts = { attach: [] };
for (let i = 0; i < argv.length; i++) {
	const k = argv[i];
	if (!k.startsWith('--')) continue;
	const name = k.slice(2);
	const v = argv[i + 1];
	i++;
	if (name === 'attach') opts.attach.push(v);
	else opts[name] = v;
}

const types = {
	'.pdf': 'application/pdf',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.txt': 'text/plain',
	'.csv': 'text/csv',
	'.zip': 'application/zip'
};
const body = {
	from: opts.from || 'Ana Ruiz <ana@example.com>',
	to: opts.to ? opts.to.split(',') : undefined,
	cc: opts.cc ? opts.cc.split(',') : undefined,
	subject: opts.subject || 'Hello from local dev',
	text:
		opts.text ?? (opts.html ? undefined : 'This message was delivered by the local fake Resend.'),
	html: opts.html,
	in_reply_to: opts['in-reply-to'],
	references: opts['in-reply-to'],
	attachments: opts.attach.map((f) => ({
		filename: path.basename(f),
		content_type: types[path.extname(f).toLowerCase()] || 'application/octet-stream',
		content_base64: fs.readFileSync(f).toString('base64')
	}))
};
// The running dev:local's port, as it recorded it in .dev/ports.json.
const port = resolvePorts({ fromRecord: true }).resend;
try {
	const r = await fetch(`http://127.0.0.1:${port}/_deliver`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(30000)
	});
	const out = await r.json();
	console.log(JSON.stringify(out, null, 2));
	process.exit(out.webhook_status === 200 ? 0 : 1);
} catch (e) {
	console.error(
		`Could not reach the fake Resend on port ${port}. Is \`npm run dev:local\` running? (${e.message})`
	);
	process.exit(1);
}
