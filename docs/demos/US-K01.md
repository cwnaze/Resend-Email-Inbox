# Local dev with no real credentials

*2026-12-22T05:08:39Z by Showboat 0.6.1*
<!-- showboat-id: d656c608-3ba5-45e4-8c05-b47cf31a7477 -->

US-K01. `npm run dev:local` runs the whole app on this machine against a local libSQL file, an in-repo fake R2 and an in-repo fake Resend, with no real credentials. The verifier needs `npm run dev:local` running (default ports 5173 / 9810 / 9820).

R2_ENDPOINT is honoured only for loopback URLs; unset, the endpoint is Cloudflare R2 exactly as before.

```bash
npx tsx -e "import { r2Endpoint } from './src/lib/server/r2/endpoint.ts'; console.log(JSON.stringify(r2Endpoint('acct', undefined))); console.log(JSON.stringify(r2Endpoint('acct', 'http://127.0.0.1:9810'))); for (const u of ['https://evil.example', 'http://10.0.0.5:9000', 'not a url']) { try { r2Endpoint('acct', u); console.log('ACCEPTED', u); } catch (e) { console.log('refused', u); } }"
```

```output
{"endpoint":"https://acct.r2.cloudflarestorage.com","forcePathStyle":false}
{"endpoint":"http://127.0.0.1:9810","forcePathStyle":true}
refused https://evil.example
refused http://10.0.0.5:9000
refused not a url
```

The repo's own R2 check (upload, presigned GET, delete, 404 after delete) against the fake R2.

```bash
R2_ACCOUNT_ID=x R2_ACCESS_KEY_ID=local-dev R2_SECRET_ACCESS_KEY=local-dev-secret R2_BUCKET_NAME=inbox-dev R2_ENDPOINT=http://127.0.0.1:9810 npx tsx src/lib/server/r2/verify.mts 2>&1 | grep -E '^(upload|fetch|fetched|delete)'
```

```output
upload: ok
fetch via presigned url status: 200
fetched body matches: true
delete: ok
fetch after delete status (expect 4xx): 404
```

A delivery through the fake Resend: the app verifies the Svix signature, fetches the message and its attachment, and stores both.

```bash
printf 'quarterly numbers\n' > /tmp/us-k01-report.txt && npm run -s dev:deliver -- --from 'Ana Ruiz <ana@example.com>' --subject 'US-K01 demo' --text 'Numbers attached.' --attach /tmp/us-k01-report.txt | node -e "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{const o=JSON.parse(s);console.log('webhook', o.webhook_status, JSON.parse(o.webhook_body).duplicate === false ? 'stored' : 'duplicate')})"
```

```output
webhook 200 stored
```

Requesting a login code records it in .dev/resend/outbox.jsonl and prints it to the dev:local terminal; nothing reaches api.resend.com. (The request status is not captured: a re-run can hit the endpoint rate limit, and the earlier code is still on record.)

```bash
curl -s -o /dev/null -X POST -H 'origin: http://localhost:5173' http://localhost:5173/api/auth/request-code; node -e "const l=require('fs').readFileSync('.dev/resend/outbox.jsonl','utf8').trim().split('\\n').map(JSON.parse).filter(o=>o.subject==='Your login code'); console.log('login codes recorded:', l.length>0, '| to:', [...new Set(l.map(o=>o.to.join(',')))].join(' '), '| from:', [...new Set(l.map(o=>o.from))].join(' '))"
```

```output
login codes recorded: true | to: casey@localhost.test | from: auth@caseynazelrod.com
```

```bash
npm run -s check 2>&1 | grep -oE '[0-9]+ ERRORS [0-9]+ WARNINGS'
```

```output
0 ERRORS 0 WARNINGS
```
