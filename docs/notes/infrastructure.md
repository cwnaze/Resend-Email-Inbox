# Infrastructure — Turso/Drizzle + Cloudflare R2

## Database (Turso / Drizzle)

- `src/lib/server/db/index.ts` exports `db`, a `drizzle-orm/libsql` client built from `TURSO_DATABASE_URL`/`TURSO_AUTH_TOKEN` read via `$env/dynamic/private` (not `$env/static/private` — keeps the module importable even in contexts where those vars aren't statically inlined). Only import this from server-only code (`+page.server.ts`, `+server.ts`, `src/lib/server/**`).
- `src/lib/server/db/schema.ts` is the single Drizzle schema file; `drizzle.config.ts` (repo root, `dialect: 'turso'`) points at it and at `./drizzle` for generated migrations.
- Full schema (since US-D01): `contacts`, `threads`, `emails`, `attachments`, `auth_codes`, `sessions`, per `tasks/prd-data-model.md`. Booleans are `integer({ mode: 'boolean' })`, JSON address-list columns are `text({ mode: 'json' })`, timestamps are `integer({ mode: 'timestamp_ms' })`. Declare indexes via the `sqliteTable(name, columns, (table) => [index(...), uniqueIndex(...)])` array-builder form (current drizzle-orm API), and FKs via `.references(() => otherTable.column)` on the column definition. FK enforcement is connection-dependent: a plain local SQLite connection needs `PRAGMA foreign_keys = ON` before it will _reject_ a violation, but the remote Turso connection these scripts open **does** enforce them (observed in US-E04: deleting a `threads` row before its `emails` rows fails with `SQLITE_CONSTRAINT`). So always delete children before parents, and don't assume a violation will pass silently. `src/lib/server/db/verify-schema.mts` is a standalone script (same `process.env`-reading, `tsx`-run pattern as `src/lib/server/r2/verify.mts`) that smoke-tests the live schema — extend it rather than writing new ad hoc scripts for future schema changes.
- Real Turso credentials live only in the gitignored root `.env` (never commit them); `.env.example` documents the variable names with empty values.
- **Never give a NOT NULL column added to an existing table a `.default(false)` (or any falsy default such as `0` written as a JS value).** drizzle-kit's libsql push treats a falsy default as _no default_, decides the NOT NULL column needs an empty table, and plans `DELETE FROM <table>`, which `push --force` (what `dev:local` runs) executes silently, and a plain `db:push` offers as an approval prompt. Write the default as SQL instead: `.default(sql\`false\`)`(matches how`is_read`is stored). This wiped every local thread once (US-M01's`is_starred`), caught before any production push; replaying the push on a copy is how to check a schema change is safe. `dev:local`now copies`.dev/local.db`to`.dev/backups/` (five newest kept) before every push.
- **A column added by `ALTER TABLE … ADD` (`threads.is_starred`) never compares equal again**, so every later push plans `ALTER COLUMN "is_starred"`, and libsql's ALTER COLUMN path drops and recreates **every** index around it. It keeps the data (checked on a copy), but a push that also adds a new index fails with `no such index: <new index>`, because the drop list includes the index it hasn't created yet. Create the new index by hand first (`CREATE INDEX IF NOT EXISTS …`, matching the schema) and push again. Read the planned statements before a prod push: the expected noise is that one ALTER plus the index drop/recreate, never `DELETE`, `DROP TABLE` or a `__new_` rebuild.
- **Before running `npm run db:push` against production, read the statements it prints.** Anything other than `CREATE TABLE`, `CREATE INDEX` or `ALTER TABLE … ADD` (a `DELETE FROM`, a `DROP TABLE`, a `__new_` table rebuild) means stop.
- **US-M01 added `threads.is_starred`, `threads.archived_at`, `threads.trashed_at` and `threads_trashed_at_idx`** (additive). Production needs `npm run db:push` before that code deploys; `dev:local` applies it on start.
- `npm run db:push` applies the schema directly to the configured Turso database (no migration files); `npm run db:generate` emits SQL migration files under `./drizzle` if a versioned-migration workflow is needed later; `npm run db:studio` opens Drizzle Studio.
- Both `drizzle.config.ts` and `src/lib/server/db/index.ts` throw at startup if either `TURSO_DATABASE_URL` or `TURSO_AUTH_TOKEN` is missing — a remote Turso connection needs both, so failing fast on either avoids a confusing runtime error from `@libsql/client` later.
- If a future story switches to `npm run db:generate` (versioned migrations instead of `db:push`), commit the generated `./drizzle/*.sql` files and the `./drizzle/meta` journal — they're a source-of-truth migration history, not disposable build output, so `./drizzle` should NOT be gitignored once it's in use.

## Object storage (Cloudflare R2)

- `src/lib/server/r2/index.ts` exports three server-only utilities: `uploadToR2(key, body, contentType?)`, `deleteFromR2(key)`, and `getR2SignedDownloadUrl(key, options?)` (default 15 min). As of US-G03 that second argument is `{ expiresInSeconds?, contentDisposition?, contentType? }`; the two response overrides become S3 `response-content-disposition`/`response-content-type` **signed query parameters**, so they are covered by the signature and whoever holds the URL cannot alter them. That is what lets a download link fix the filename the browser saves under without the stored object carrying it — see `docs/notes/thread-view.md` for how the attachment endpoint uses it (and for why the header values are escaped before being signed). Built on `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` against R2's S3-compatible API at `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`.
- The bucket is **private** — there is no `R2_PUBLIC_URL_BASE`/static public URL. Any place the app needs to let the browser fetch/download an object must call `getR2SignedDownloadUrl` on demand rather than storing a permanent URL. This affects the `attachments` table (stores `r2_object_key`, not a public URL) and any UI that lists/downloads attachments. US-G03 is the worked example: `GET /inbox/[threadId]/attachments/[attachmentId]` presigns per click and 302s the browser to R2, and the object key never reaches the client.
- Required env vars: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` (read via `$env/dynamic/private`, same pattern as the Turso vars). The module throws at import time if any are missing.
- **Deleting objects (US-M01):** the only hard delete is Delete forever / Empty trash (`docs/notes/inbox-list.md`). Rows go first, in one transaction; objects are deleted **after** the commit, best-effort, and only for keys no remaining `attachments` row names. The other order would leave rows pointing at missing objects if the transaction failed; this order can at worst strand an unreferenced object (storage, not data). A failure is logged by key, never by filename.
- Only import `src/lib/server/r2` from server-only code (`+page.server.ts`, `+server.ts`, `src/lib/server/**`) — same rule as the `db` client.

## R2 bucket CORS (US-H05)

The compose attachment picker uploads **directly from the browser** to R2 over a presigned PUT (Vercel's ~4.5 MB request-body cap makes posting a 25 MB file through a form action impossible). That is a cross-origin request, so the bucket must carry a CORS policy or the browser refuses the upload before it starts — the failure looks like an opaque network error in the console and `CORS not configured for this bucket` on an `OPTIONS` probe.

`src/lib/server/r2/set-cors.mts` is the single description of the policy and can be run against a bucket whose credentials allow it:

```
node --env-file=.env node_modules/.bin/tsx src/lib/server/r2/set-cors.mts
```

**It will 403 with the credentials in this repo.** `R2_ACCESS_KEY_ID` is an _Object_ Read & Write token; `PutBucketCors` needs _Admin_ Read & Write. The policy is therefore applied by hand in the Cloudflare dashboard (R2 → bucket → Settings → CORS Policy), and the script is kept as the authoritative record of what it should say:

```json
[
	{
		"AllowedOrigins": ["http://localhost:5173", "https://mail.caseynazelrod.com"],
		"AllowedMethods": ["PUT"],
		"AllowedHeaders": ["content-type"],
		"MaxAgeSeconds": 3600
	}
]
```

Never `*` for the origins. `PUT` only — downloads are presigned GETs the browser _navigates_ to (a 302 out of the download endpoint), which is not a CORS request at all. `content-type` must be allowed because the presigned PUT signs it, so the preflight fails without it.

Verify from a shell without any credentials:

```sh
curl -s -i -X OPTIONS "https://<account>.r2.cloudflarestorage.com/<bucket>/probe" \
  -H "Origin: http://localhost:5173" \
  -H "Access-Control-Request-Method: PUT" \
  -H "Access-Control-Request-Headers: content-type"
```

## Local dev with no real credentials (US-K01)

`npm run dev:local` (`scripts/dev-local/dev-local.mjs`) runs the app against stand-ins, all on loopback, all state under `.dev/` (gitignored; `-- --reset` starts over):

- **Database:** `TURSO_DATABASE_URL` is `pathToFileURL(.dev/local.db)` (a real file URL, so a checkout path with spaces or `#` still works) (libSQL accepts a file URL; the token check just needs a non-empty value). `drizzle-kit push --force` on every start; `seed-f03-demo.mts` once, on a fresh file.
- **R2:** `scripts/dev-local/fake-r2.mjs`, reached through `R2_ENDPOINT`. `src/lib/server/r2/endpoint.ts` (pure, relative-importable) is the **one** place the S3 endpoint is built, for the app, the seeder, `set-cors.mts` and `verify.mts`. It honours `R2_ENDPOINT` **only for loopback http(s)** and throws on anything else, because the request carries the R2 credentials; unset, it is Cloudflare R2 exactly as before. The fake does **not** check signatures or expiry, and answers CORS for any loopback origin in place of the bucket policy, so a signing or CORS bug still only shows against real R2 (`r2/verify.mts` with real credentials).
- **Resend:** `scripts/dev-local/fake-resend.mjs`, reached through `RESEND_BASE_URL` (read by the SDK itself; no app code involved). `POST /emails` is recorded in `.dev/resend/outbox.jsonl`, never sent, and a login code is printed to the terminal. `npm run dev:deliver -- --from … --subject … --text … [--attach f] [--in-reply-to <id>]` stores a message the way `emails.receiving.get` returns it and POSTs a Svix-signed `email.received` webhook to the app, so inbound runs the real verify → fetch → store → attachment path.
- **Webhook secret:** generated once into `.dev/webhook-secret` by `dev:local`; `dev:run` only reads it (and refuses to run without it), so it can never sign with a secret the running app doesn't know.
- **Scripts:** `npm run dev:run -- <command>` (`scripts/dev-local/with-env.mjs`) runs any command with the same local environment (`scripts/dev-local/env.mjs`, shared with the launcher), e.g. `npm run dev:run -- npx tsx src/lib/server/db/verify-inbox-list.mts`. The verify scripts' headers still show the `--env-file=.env` form, which targets production. Scripts that reach R2 or Resend need `dev:local` running. Both commands pass their children the whole shell environment minus a blocklist (`DROP` in `env.mjs`: the app's own `TURSO_`/`R2_`/`RESEND_`/`AUTH_`/`CONTACT_` namespaces, which are then set to local values, plus cloud credentials like `AWS_*`/`CLOUDFLARE_*`/`VERCEL*`), so no stray production value reaches a local run. `dev:local` records its ports (and its pid) in `.dev/ports.json` once Vite answers on its port, never over the record of another live `dev:local`, and removes the record on exit; a record whose pid is gone, or that doesn't hold three valid ports, is ignored. `dev:run` and `dev:deliver` read them from there, so a non-default `APP_PORT`/`FAKE_*_PORT` only has to be set on the `dev:local` shell. macOS and Linux only (WSL on Windows). A shell `WEBHOOK_BASE_URL` reaches a `dev:run` script only when it is loopback, so the production re-run in `docs/notes/inbound.md` still needs its own explicit `--env-file=.env` command. `r2/verify.mts` and `r2/set-cors.mts` are the deliberate exceptions to running scripts through `dev:run`: they exist to test and configure the real bucket's signing and CORS, which the fake doesn't check.
- **The fakes run inside the launcher's own process**, so setup steps must spawn **async**: a `spawnSync` of the seeder (which uploads to the fake R2) deadlocks the event loop that would answer it.
- `dev:local` refuses to start while any env file Vite loads in dev exists (`.env`, `.env.local`, `.env.development`, `.env.development.local`), since its possibly-real values would load alongside the fakes, unless `--allow-env` is passed.
- The demo seed runs until it has succeeded once (`.dev/seeded`), not just while `.dev/local.db` is missing: drizzle-kit creates the file before the seed runs.
- A fake answers 500 to any request it can't handle rather than throwing, and the launcher kills Vite on any exit, so a crash never leaves Vite holding the port.
- Vite runs with `--host 127.0.0.1`, and the fake Resend posts webhooks there: left to bind `localhost`, Vite can listen on `::1` only and the webhook would be refused.
- The fake R2 answers only a loopback `Host`, and, when an `Origin` is sent, only the local app's own (`http://localhost|127.0.0.1:<APP_PORT>`; browser uploads come from there); bucket names follow S3's rule and no path can leave `.dev/r2`.
- The fake Resend answers only requests with a loopback `Host` and no `Origin` (403 otherwise), so a page open in the browser can't inject mail through `/_deliver` or read login codes from `/_outbox` by DNS rebinding.
- The app's login-code rate limit applies locally too; `-- --reset` clears it along with everything else.
