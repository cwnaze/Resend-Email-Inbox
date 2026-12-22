// Who this inbox is (server-only). Every address the app sends as, files mail under, or derives a
// domain from comes from one env var, so a deployment on any domain connected to Resend needs no
// code change:
//
//   INBOX_EMAIL  required  The mailbox this app is: where its inbound mail is addressed and the
//                          address outbound mail is sent as (e.g. you@yourdomain.com). Its domain
//                          must be the one verified in Resend, and it must be on the domain whose
//                          MX Resend holds, so replies come back through the inbound webhook.
//   INBOX_NAME   optional  The owner's name: the display name on mail sent from the inbox
//                          ("Casey Nazelrod <you@yourdomain.com>") and the auto-reply's signature.
//
// Derived from INBOX_EMAIL's domain, never configured separately:
//   auth@<domain>      sends login codes
//   no-reply@<domain>  sends the contact-form auto-reply
//
// Reads are lazy (at first use, not at import): `npm run build` imports every `+server.ts`, so an
// import-time check would make the build require production settings (see CLAUDE.md).
import { env } from '$env/dynamic/private';

// The same loose shape check the contact form uses: one `@`, a dotted domain, no whitespace.
const EMAIL_SHAPE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** The mailbox this app is, from INBOX_EMAIL, lowercased. Throws if unset or malformed. */
export function getInboxEmail(): string {
	const value = env.INBOX_EMAIL?.trim().toLowerCase();
	if (!value) throw new Error('INBOX_EMAIL is not set');
	if (!EMAIL_SHAPE.test(value)) throw new Error('INBOX_EMAIL is not an email address');
	return value;
}

/** The domain connected to Resend: INBOX_EMAIL's domain part. */
export function getMailDomain(): string {
	return getInboxEmail().split('@')[1];
}

/** Sender of login-code emails. */
export function getAuthSender(): string {
	return `auth@${getMailDomain()}`;
}

/** Sender of automated mail nobody should reply to (the contact-form acknowledgement). */
export function getNoReplySender(): string {
	return `no-reply@${getMailDomain()}`;
}

/** The owner's name for signatures and the From display name, or null when INBOX_NAME is unset. */
export function getInboxName(): string | null {
	// Header-safe: no line breaks, quotes or angle brackets can reach a From header.
	const name = env.INBOX_NAME?.replace(/[\r\n"<>\\]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	return name || null;
}

/** `"Name" <address>` when INBOX_NAME is set, else the bare address. */
export function withDisplayName(address: string): string {
	const name = getInboxName();
	return name ? `"${name}" <${address}>` : address;
}
