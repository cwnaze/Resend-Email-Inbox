# Product

<!-- impeccable:product-schema 1 -->

> Written 2026-12-22 without an interview: the owner asked for a full redesign and went to bed, telling the agent to keep working. Facts marked _(inferred)_ come from the repository (`tasks/prd-*.md`, `CLAUDE.md`, `docs/notes/`) and await the owner's confirmation; everything else is stated there outright.

## Platform

web

## Users

One person: the app's owner, reading and answering the mail sent to their own domain (`something@caseynazelrod.com`), from a desktop browser and from a phone. There is no second user, no signup and no team.

## Product Purpose

A purpose-built inbox for one mailbox, replacing a generic webmail client. Mail arrives through Resend's inbound webhook, is stored in the app's own database (attachments in a private R2 bucket), and is read, replied to, forwarded and composed here, sent through Resend. Success: new mail shows up within seconds, reading and replying are fast and calm, and the app is fully usable at 375px with no horizontal scrolling.

## Positioning

It is the owner's own mail client, built on their own domain and infrastructure, so it can look and behave exactly as they want rather than like any webmail product. _(inferred: the PRDs call it "personal, aesthetically considered".)_

## Operating Context

- Login is one button: a six-digit code is emailed to a fixed address, and there is no password or email field.
- Day to day: scan the thread list (All / Unread / Read, search with operators), open a thread, read sanitized HTML mail in a sandboxed frame with remote images blocked until allowed, download attachments, reply, forward, compose with attachments (uploaded straight to R2), and keep a contacts list that fills itself from inbound mail.
- Desktop and phone browsers, any time of day _(inferred)_.

## Capabilities and Constraints

- SvelteKit (Svelte 5 runes), Tailwind CSS v4 with CSS-first `@theme` tokens in `src/routes/layout.css`, deployed on Vercel from `main`.
- Search covers subject, sender, recipients and body text with Gmail-style operators (US-M05); one receiving address, no multi-user anything.
- Email bodies are third-party HTML rendered inside a sandboxed `srcdoc` iframe with its own CSP: the app's styling stops at the frame.
- Everything mutating under `(app)/` checks the session itself; links go through `resolve()`; see `CLAUDE.md` for the full contract.

## Brand Commitments

- Name in use: **dusk // inbox** (the wordmark in the current shell and login).
- **Owner's brief for the 2026-12 redesign, binding:** "ascii only", "big ascii style", smooth motion rather than "boring ascii animations", ASCII used "to add depth, not full 3d", layers, and "ascii topography with flow animations".

## Evidence on Hand

- Real content is the owner's mail; local development uses the demo seeder (`src/lib/server/db/seed-f03-demo.mts`) and `npm run dev:deliver`. No testimonials, metrics or marketing claims exist, and none may be invented.

## Product Principles

1. Reading and replying come first; nothing on screen may slow down the task.
2. Calm by default: new mail is clearly marked, and nothing else competes for attention.
3. One person's tool: no team, sharing or growth affordances.
4. Mail content is untrusted: sanitized, sandboxed, remote images off until asked.

## Accessibility & Inclusion

- Fully usable at 375px with no horizontal scroll (PRD success metric).
- Indefinite animation honors `prefers-reduced-motion` (existing contract in `docs/notes/ui.md`).
- Keyboard and screen-reader use per the existing component contracts (`role="status"`, `role="alert"` placement, `aria-busy`) _(the WCAG level is not stated; AA assumed)_.
