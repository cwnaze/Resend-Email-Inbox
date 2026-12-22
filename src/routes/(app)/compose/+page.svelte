<script lang="ts">
	/**
	 * The compose screen (US-H01).
	 *
	 * To / Cc / Bcc (Cc and Bcc collapsible) / Subject / plain-text body, with the
	 * Send button gated on the same `validateComposeDraft` the action re-checks
	 * server-side.
	 *
	 * Plain text, not a rich-text editor. The criterion allows an editor "if plain
	 * text always works", and a `<textarea>` is the version where plain text
	 * cannot stop working: no contenteditable, no paste sanitisation, nothing to
	 * serialise, and the body that reaches the send call is exactly the characters
	 * that were typed.
	 *
	 * Submitting a valid draft sends it (US-H02). A send that went out redirects
	 * away with a one-shot "Sent" notice (US-M03, `SentToast.svelte` in the shell);
	 * only a refused send renders here, with the draft still in the fields.
	 *
	 * US-M03 adds drafts: the screen autosaves (debounced while typing, and with
	 * `keepalive` as the page is left) to `PUT /compose/drafts`, and says so in its
	 * header. See the autosave section below and `docs/notes/compose.md`.
	 */
	import { onMount, untrack } from 'svelte';
	import { browser } from '$app/environment';
	import { beforeNavigate, invalidate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import RecipientField from './RecipientField.svelte';
	import AttachmentField from './AttachmentField.svelte';
	import BigAscii from '$lib/ascii/BigAscii.svelte';
	import { plate } from '$lib/ascii/plate';
	import ErrorMessage from '$lib/components/ErrorMessage.svelte';
	import { validateComposeDraft } from '$lib/compose/addresses';
	import { unsettledAttachments, type AttachmentItem } from '$lib/compose/attachments';
	import { isDraftBlank } from '$lib/compose/drafts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// Seeded from the action's echoed draft so a rejected submit re-renders what
	// was typed instead of an empty form (US-H02 FR-4, built in from the start).
	//
	// `untrack` because this is a deliberate one-time seed of editable state from
	// a prop, not a binding: once the owner is typing, the field is the source of
	// truth and a later `form` update must not overwrite it. The form is a plain
	// (non-`enhance`d) POST, so a result arrives with a fresh page render and
	// therefore a fresh mount — this reads the new draft every time it matters.
	//
	// Precedence, newest first: a refused submit's echo (it is newer than any
	// autosave), then a resumed draft (US-M03, `?draft=<id>` — the owner's edits
	// outrank the template they started from), then the reply / reply-all /
	// forward pre-fill. A *successful* send never renders this page any more — it
	// redirects — so there is no "sent" case to skip.
	const seed = untrack(() => (form ? form.draft : (data.savedDraft?.draft ?? data.context?.draft)));
	let to = $state(seed?.to ?? '');
	let cc = $state(seed?.cc ?? '');
	let bcc = $state(seed?.bcc ?? '');
	let subject = $state(seed?.subject ?? '');
	let body = $state(seed?.body ?? '');

	// The picked files (US-H05), seeded the same way and for the same reason the
	// draft is: the objects are already in R2, so a refused send — or a resumed
	// draft — must not leave the owner re-picking files that are sitting in the
	// bucket. Only ready (keyed) items can survive a round trip; a half-finished
	// upload has no key to come back as.
	//
	// A *forward*'s carried attachments are deliberately not in here: they are
	// looked up server-side from `?forwardOf=` at send time, so they stay the
	// read-only list further down. They still count against the size limit, which
	// is why their bytes are handed to the picker as `otherBytes`.
	let attachments = $state<AttachmentItem[]>(
		untrack(() =>
			(form ? (form.attachments ?? []) : (data.savedDraft?.attachments ?? [])).map(
				(attachment) => ({
					id: crypto.randomUUID(),
					filename: attachment.filename,
					sizeBytes: attachment.sizeBytes,
					key: attachment.key,
					status: 'ready' as const
				})
			)
		)
	);

	// Both unfinished states, not just the in-flight one: a *failed* upload has no
	// key either, so sending past one produces a message that lists a file it does
	// not carry. See `unsettledAttachments`.
	const unsettled = $derived(unsettledAttachments(attachments));
	const uploading = $derived(unsettled.some((attachment) => attachment.status === 'uploading'));

	/** What a forward already commits to the per-message size limit (US-H04). */
	const forwardedBytes = $derived(
		(data.context?.attachments ?? []).reduce((sum, attachment) => sum + attachment.sizeBytes, 0)
	);

	// Cc and Bcc start collapsed (they are the exception, not the rule) but open
	// themselves when the seed has one, so neither a rejected submit nor a resumed
	// draft can hide typed addresses behind a closed toggle. Reply all opens Cc.
	let ccOpen = $state((seed?.cc ?? '') !== '');
	let bccOpen = $state((seed?.bcc ?? '') !== '');

	// Which fields have been interacted with. Validation messages are gated on
	// this so an untouched form doesn't open covered in complaints about text the
	// owner hasn't had a chance to type; the *button* is gated on validity alone.
	let touched = $state({ to: false, cc: false, bcc: false, content: false });

	const validation = $derived(validateComposeDraft({ to, cc, bcc, subject, body }));
	const sendable = $derived(validation.valid && unsettled.length === 0);

	// A returned 400 means the server rejected it, so its messages show
	// unconditionally — that submit *is* the interaction.
	const submitted = $derived(form?.errors !== undefined);

	// A plain function, deliberately not a `$derived` closure: `$derived` tracks
	// what its expression reads *when it runs*, and a returned closure reads
	// nothing at creation time, so the memo would never invalidate. Called from
	// the template, this tracks `validation`/`touched` at render time instead.
	function showError(field: 'to' | 'cc' | 'bcc' | 'content'): string | undefined {
		return submitted || touched[field] ? validation.errors[field] : undefined;
	}

	/** What this screen is: a new message, a reply, a reply all or a forward. */
	const heading = $derived(
		data.context === null
			? 'New message'
			: data.context.mode === 'reply'
				? 'Reply'
				: data.context.mode === 'replyAll'
					? 'Reply all'
					: 'Forward'
	);

	// This screen's draft id (US-M03). Minted by the load when the URL had none, so
	// it is known before the first save and every save is the same upsert.
	const draftId = untrack(() => data.draftId);

	/**
	 * The query this screen is parameterized by: its draft, and what it answers.
	 * The same parameters go on the page URL (once the draft exists) and on every
	 * form action URL.
	 *
	 * They ride in the **action URL**, not in hidden inputs, because a form
	 * action's query *replaces* the page's: posting to a bare `?/send` lands on
	 * `/compose?/send` with no `replyTo`, so the page that renders a rejected send
	 * would re-render as an ordinary new message — same fields, but the next Send
	 * would start a new thread instead of continuing the conversation, and nothing
	 * on screen would say so. A forward has *more* riding on this than a reply: its
	 * attachments are looked up from that id at send time.
	 */
	const query = $derived.by(() => {
		const draft = `draft=${encodeURIComponent(draftId)}`;
		if (!data.context) return draft;
		const key =
			data.context.mode === 'reply'
				? 'replyTo'
				: data.context.mode === 'replyAll'
					? 'replyAll'
					: 'forwardOf';
		return `${draft}&${key}=${encodeURIComponent(data.context.emailId)}`;
	});
	const sendAction = $derived(`?/send&${query}`);
	const discardAction = $derived(`?/discard&${query}`);

	/**
	 * Marks the *edited* field touched, not the whole form.
	 *
	 * One delegated handler rather than one per control (and rather than a
	 * callback prop threaded into `RecipientField`), keyed off the submitted field
	 * name the inputs already carry. Marking everything touched on any keystroke
	 * is what made typing the first character of an address pop up a complaint
	 * about the missing subject.
	 */
	function onFormInput(event: Event) {
		const name = (event.target as HTMLElement & { name?: string }).name;
		if (name === 'to' || name === 'cc' || name === 'bcc') touched[name] = true;
		else touched.content = true;
	}

	// -------------------------------------------------------------------------
	// Autosave (US-M03)
	// -------------------------------------------------------------------------
	//
	// The whole draft is serialized into one string, and "is there anything to
	// save" is a string comparison against the last thing the server accepted.
	// Only keyed attachments are part of it: a file still uploading has nothing
	// to remember yet, and its key arriving changes the snapshot and saves again.
	//
	// The baseline is what the screen *opened* with, so opening a reply and
	// walking away creates no draft — the pre-fill is not the owner's writing.
	// After a refused send the baseline is empty instead: what came back in
	// `form.draft` may be newer than the last autosave, so it is saved at once.

	const snapshot = $derived(
		JSON.stringify({
			id: draftId,
			to,
			cc,
			bcc,
			subject,
			body,
			mode: data.context?.mode ?? null,
			sourceEmailId: data.context?.emailId ?? null,
			attachments: attachments
				.filter((attachment) => attachment.key !== null)
				.map(({ key, filename, sizeBytes }) => ({ key, filename, sizeBytes }))
		})
	);
	const blank = $derived(isDraftBlank({ to, cc, bcc, subject, body, attachments }));

	/** How long typing must pause before a save, and the longest a change may wait. */
	const SAVE_DEBOUNCE_MS = 1200;
	const SAVE_MAX_WAIT_MS = 8000;
	const SAVE_RETRY_MS = 5000;

	type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
	let saveStatus = $state<SaveStatus>(untrack(() => (data.savedDraft && !form ? 'saved' : 'idle')));
	let savedAt = $state<Date | null>(untrack(() => data.savedDraft?.updatedAt ?? null));
	// Does a row exist for this id? Decides whether a now-blank draft has to be
	// deleted on the server or can simply not be saved.
	let stored = $state(untrack(() => data.savedDraft !== null));
	// The draft was sent or discarded from another tab; this page no longer saves it.
	let draftGone = $state(false);
	let lastSaved: string | null = untrack(() => (form ? null : snapshot));
	let timer: ReturnType<typeof setTimeout> | undefined;
	let dirtySince: number | null = null;
	let inflight: Promise<void> | null = null;
	// The leave flush's request (hidden tab, pagehide). Outside `inflight`'s queue, but Send
	// still waits for it: a flush landing after the send deleted the draft would recreate it.
	let flushing: Promise<void> | null = null;
	let queued = false;
	// Set the moment the form is submitted (Send or Discard). From then on nothing
	// may save: a save landing after the send deleted the draft would resurrect it
	// in the Drafts list, one click from sending the same mail twice.
	let submitting = false;
	// True only for the one re-submit `onSubmit` itself issues after waiting out
	// an in-flight save; every other submit after the first is a double press.
	let resubmitting = false;

	const draftsUrl = resolve('/(app)/compose/drafts');
	// Set as a navigation away starts (and on teardown). A save started on the way out can
	// finish mid-navigation or after the next page shows; it must not write this page's URL
	// then (it would cancel the navigation or overwrite the next page's address).
	let left = false;
	/**
	 * Browsers refuse a `keepalive` body over 64 KiB, and a reply quoting a long
	 * newsletter is past that. Bigger payloads go as an ordinary request (which an
	 * in-app navigation doesn't cancel); only closing the tab can still lose them.
	 */
	const KEEPALIVE_MAX_BYTES = 60_000;

	async function put(payload: string, keepalive: boolean): Promise<void> {
		const response = await fetch(stored ? `${draftsUrl}?existing=1` : draftsUrl, {
			method: 'PUT',
			headers: { 'content-type': 'application/json' },
			body: payload,
			keepalive
		});
		if (!response.ok) throw new Error(`draft save failed: ${response.status}`);
		const result = (await response.json()) as {
			saved: boolean;
			created?: boolean;
			updatedAt?: string;
			gone?: boolean;
		};
		if (result.gone) {
			// Sent or discarded elsewhere (another tab): stop saving, and say so.
			lastSaved = payload;
			stored = false;
			draftGone = true;
			saveStatus = 'idle';
			void invalidate('app:drafts');
			return;
		}
		lastSaved = payload;
		if (result.updatedAt) savedAt = new Date(result.updatedAt);
		const wasStored = stored;
		stored = result.saved;
		saveStatus = result.saved ? 'saved' : 'idle';
		// The first save makes the draft real: put its id in the address bar so a
		// reload (or a crash) resumes it, and refresh the shell's Drafts count. A
		// blank draft that was deleted changes the count too.
		// Not once the page is left: an invalidate during a navigation re-runs the current
		// page and overrides the navigation (the owner would stay on compose). The shell's
		// load re-runs on every navigation anyway, so the count is fresh where they land.
		if (stored !== wasStored && !left) void invalidate('app:drafts');
		if (result.created && !left) {
			replaceState(`${resolve('/(app)/compose')}?${query}` as ResolvedPathname, {});
		}
	}

	/** Saves now if anything changed. One request at a time; a change mid-flight queues one more. */
	function save(): Promise<void> | void {
		clearTimeout(timer);
		timer = undefined;
		if (submitting || draftGone) return;
		if (inflight) {
			queued = true;
			return inflight;
		}
		const payload = snapshot;
		if (payload === lastSaved) {
			dirtySince = null;
			return;
		}
		// Nothing written yet and nothing to write: not a draft.
		if (blank && !stored) {
			lastSaved = payload;
			dirtySince = null;
			saveStatus = 'idle';
			return;
		}
		dirtySince = null;
		saveStatus = 'saving';
		inflight = put(payload, false)
			.catch((error) => {
				console.error(error);
				saveStatus = 'error';
				timer = setTimeout(() => void save(), SAVE_RETRY_MS);
			})
			.finally(() => {
				inflight = null;
				if (queued) {
					queued = false;
					void save();
				}
			});
		return inflight;
	}

	/**
	 * The page is going away (a link, Back, closing the tab, the phone switching
	 * apps). Whatever is unsaved goes out with `keepalive`, which lets the request
	 * outlive the document. Not routed through `save()`'s queue: a queued save
	 * would never run once the page is gone.
	 */
	function flushOnLeave() {
		clearTimeout(timer);
		timer = undefined;
		if (submitting || draftGone) return;
		const payload = snapshot;
		if (payload === lastSaved || (blank && !stored)) return;
		const keepalive = new Blob([payload]).size <= KEEPALIVE_MAX_BYTES;
		const request = put(payload, keepalive).catch((error) => {
			console.error(error);
			// Still here (the tab was only hidden, or the navigation was cancelled): mark
			// it and try again, rather than waiting for the next keystroke.
			if (left) return;
			saveStatus = 'error';
			clearTimeout(timer);
			timer = setTimeout(() => void save(), SAVE_RETRY_MS);
		});
		const tracked: Promise<void> = request.finally(() => {
			if (flushing === tracked) flushing = null;
		});
		flushing = tracked;
	}

	// Debounce: every change restarts the timer, but a change never waits longer
	// than SAVE_MAX_WAIT_MS, so steady typing still saves.
	$effect(() => {
		const current = snapshot;
		if (!browser || submitting || draftGone || current === lastSaved) return;
		const now = Date.now();
		dirtySince ??= now;
		clearTimeout(timer);
		const wait = Math.min(SAVE_DEBOUNCE_MS, Math.max(0, dirtySince + SAVE_MAX_WAIT_MS - now));
		timer = setTimeout(() => void save(), wait);
	});

	// Mark the page as left before flushing: the flush's first save can resolve while the
	// next page is still loading, and a replaceState then would cancel that navigation.
	beforeNavigate(() => {
		left = true;
		flushOnLeave();
	});

	onMount(() => {
		const onHide = () => {
			if (document.visibilityState === 'hidden') flushOnLeave();
		};
		document.addEventListener('visibilitychange', onHide);
		window.addEventListener('pagehide', flushOnLeave);
		return () => {
			left = true;
			document.removeEventListener('visibilitychange', onHide);
			window.removeEventListener('pagehide', flushOnLeave);
			clearTimeout(timer);
		};
	});

	let formElement = $state<HTMLFormElement | null>(null);
	let sendButton = $state<HTMLButtonElement | null>(null);

	/**
	 * Every submit (Send or Discard) stops autosave first, and waits out a save
	 * already on the wire — then re-submits with the same submitter, so Discard's
	 * `formaction` survives. A save still in flight when the send lands could
	 * otherwise re-create the draft the send just deleted.
	 */
	function onSubmit(event: SubmitEvent) {
		if (resubmitting) {
			resubmitting = false;
			return;
		}
		// A second press while the first submit is on its way would send twice.
		if (submitting) {
			event.preventDefault();
			return;
		}
		submitting = true;
		clearTimeout(timer);
		const pending = [inflight, flushing].filter((p): p is Promise<void> => p !== null);
		if (pending.length > 0) {
			event.preventDefault();
			const submitter = event.submitter as HTMLButtonElement | null;
			void Promise.allSettled(pending).then(() => {
				resubmitting = true;
				formElement?.requestSubmit(submitter);
			});
		}
	}

	/** Cmd/Ctrl+Enter sends from anywhere in the form, when Send itself would. */
	function onFormKeydown(event: KeyboardEvent) {
		if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.isComposing) return;
		event.preventDefault();
		if (sendable) {
			formElement?.requestSubmit(sendButton);
		} else {
			// Say why nothing happened, the way a click on an enabled-looking button would.
			touched = { to: true, cc: true, bcc: true, content: true };
		}
	}

	// The shortcut's label follows the platform, read once on the client.
	let shortcut = $state('Ctrl+Enter');
	onMount(() => {
		if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) shortcut = 'Cmd+Enter';
	});

	// Discard asks first (US-M03): the button only reveals the real one.
	let confirmingDiscard = $state(false);
	let confirmButton = $state<HTMLButtonElement | null>(null);
	$effect(() => {
		if (confirmingDiscard) confirmButton?.focus();
	});
	const canDiscard = $derived(!blank || stored);

	/** "2:41 PM" — the save time for the header's title attribute. */
	function clock(date: Date): string {
		return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
	}
</script>

<svelte:head>
	<title>{data.context === null ? 'Compose' : heading} — Inbox</title>
</svelte:head>

<div class="mx-auto w-full max-w-[860px] px-3 pt-5 pb-16 sm:px-6 sm:pt-9">
	<section use:plate={1} class="enter-plate flex flex-col plate">
		<header class="border-b border-border px-4 pt-5 pb-4 sm:px-6 sm:pt-6">
			<div class="flex items-baseline justify-between gap-3">
				<!-- A reply or forward goes back where it was started from, not to the list. -->
				{#if data.context}
					<a
						href={resolve('/(app)/inbox/[threadId]', { threadId: data.context.threadId })}
						class="link-hachure text-xs"
					>
						<span aria-hidden="true" class="arrow">&lt;--&nbsp;</span>Thread
					</a>
				{:else}
					<a href={resolve('/(app)/inbox')} class="link-hachure text-xs">
						<span aria-hidden="true" class="arrow">&lt;--&nbsp;</span>Inbox
					</a>
				{/if}
				<!--
				The autosave state (US-M03). Always rendered, so the live region exists
				before its text changes — a region inserted with its text already in it is
				not announced. Ochre legend brackets like the rest of the chart's state.
			-->
				<p
					id="draft-status"
					role="status"
					class="text-2xs whitespace-nowrap {saveStatus === 'error'
						? 'text-danger'
						: 'text-text-muted'}"
					title={saveStatus === 'saved' && savedAt ? `Draft saved at ${clock(savedAt)}` : undefined}
				>
					{#if draftGone}
						Sent or discarded in another tab; not saving
					{:else if saveStatus === 'saving'}
						<span aria-hidden="true" class="text-accent-secondary">[</span><span class="saving"
							>Saving…</span
						><span aria-hidden="true" class="text-accent-secondary">]</span>
					{:else if saveStatus === 'saved'}
						<span aria-hidden="true" class="text-accent-secondary">[</span><span class="saved"
							>Saved</span
						><span aria-hidden="true" class="text-accent-secondary">]</span>
					{:else if saveStatus === 'error'}
						Not saved, retrying
					{/if}
				</p>
			</div>
			<!-- The big lettering is the visible heading; the words it spells are the accessible name. -->
			<h1 class="mt-4 block w-full">
				<span class="sr-only">{heading}</span>
				<BigAscii
					text={data.context === null
						? 'compose'
						: data.context.mode === 'forward'
							? 'forward'
							: 'reply'}
					split={3}
				/>
			</h1>
			{#if data.context?.mode === 'replyAll'}
				<!-- The lettering stays REPLY; the legend says which kind. -->
				<p aria-hidden="true" class="mt-2 text-2xs tracking-wide text-accent-secondary uppercase">
					to all recipients
				</p>
			{/if}
		</header>

		<!--
		A real `method="POST"` form at the action, not a JS-only handler: the
		disabled button is a convenience for a browser running our code, and
		`validateComposeDraft` running again in the action is what actually enforces
		the rule (see the button's own comment for how no-JS keeps working).
	-->
		<!-- The keydown is Cmd/Ctrl+Enter, delegated from every field inside the form. -->
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<form
			id="compose-form"
			bind:this={formElement}
			method="POST"
			action={sendAction}
			class="flex flex-col gap-5 px-4 py-5 sm:px-6"
			novalidate
			oninput={onFormInput}
			onkeydown={onFormKeydown}
			onsubmit={onSubmit}
		>
			<RecipientField
				name="to"
				label="To"
				bind:value={to}
				contacts={data.contacts}
				error={showError('to')}
				required
			/>

			<!--
			When collapsed, Cc / Bcc are not rendered at all, so the form submits no
			such field — the action reads a missing field as `''`, which is the same
			thing an empty one means. Nothing hidden holds a stale value.
		-->
			{#if ccOpen}
				<RecipientField
					name="cc"
					label="Cc"
					bind:value={cc}
					contacts={data.contacts}
					error={showError('cc')}
				/>
			{/if}
			{#if bccOpen}
				<RecipientField
					name="bcc"
					label="Bcc"
					bind:value={bcc}
					contacts={data.contacts}
					error={showError('bcc')}
				/>
			{/if}
			{#if !ccOpen || !bccOpen}
				<div class="flex gap-2">
					{#if !ccOpen}
						<button
							id="cc-toggle"
							type="button"
							onclick={() => (ccOpen = true)}
							class="toggle"
							aria-expanded="false"
						>
							<span class="plus" aria-hidden="true">+</span>Cc
						</button>
					{/if}
					{#if !bccOpen}
						<button
							id="bcc-toggle"
							type="button"
							onclick={() => (bccOpen = true)}
							class="toggle"
							aria-expanded="false"
						>
							<span class="plus" aria-hidden="true">+</span>Bcc
						</button>
					{/if}
				</div>
			{/if}

			<div class="flex flex-col gap-1">
				<label for="subject" class="text-2xs tracking-wide text-accent-secondary uppercase"
					>Subject</label
				>
				<input
					id="subject"
					name="subject"
					type="text"
					bind:value={subject}
					autocomplete="off"
					class="well w-full px-2.5 py-1.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
				/>
			</div>

			<div class="flex flex-col gap-1">
				<label for="body" class="text-2xs tracking-wide text-accent-secondary uppercase"
					>Message</label
				>
				<!-- Sans, not mono: the body is prose, and only metadata is monospace here. -->
				<textarea
					id="body"
					name="body"
					bind:value={body}
					rows="14"
					class="well w-full resize-y px-2.5 py-2 text-sm leading-relaxed text-text-primary placeholder:text-text-muted focus:outline-none"
				></textarea>
			</div>

			<!--
			The files a forward is carrying (US-H04). Read-only, and there is nothing
			to remove: they are the original message's attachments, looked up
			server-side from `?forwardOf=` at send time, so a control here could only
			lie about what will be sent.
		-->
			{#if data.context && data.context.attachments.length > 0}
				<div class="flex flex-col gap-1">
					<h2 class="text-xs text-text-muted">
						Forwarded {data.context.attachments.length === 1 ? 'attachment' : 'attachments'}
					</h2>
					<ul class="flex flex-col gap-1">
						{#each data.context.attachments as attachment (attachment.id)}
							<li class="flex items-baseline gap-2 text-xs text-text-primary">
								<span class="min-w-0 break-all">{attachment.filename}</span>
								<span class="shrink-0 text-text-muted">{attachment.size}</span>
							</li>
						{/each}
					</ul>
				</div>
			{/if}

			<!--
			The picker (US-H05). It sits below the forwarded list so the two read in
			the order they will be sent: what the message already carries, then what
			the owner is adding.
		-->
			<AttachmentField bind:items={attachments} otherBytes={forwardedBytes} />

			{#if showError('content')}
				<p role="alert" class="text-sm text-danger">{validation.errors.content}</p>
			{/if}

			<div class="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-4">
				<!--
				`disabled` only in the browser (`browser && !sendable`). Server-rendered,
				the draft is empty and therefore invalid, so an unconditional `disabled`
				ships a button that a browser with no JavaScript can never re-enable — the
				action, and the server-side re-validation that is the real enforcement,
				would be unreachable.

				Also unavailable while a file is still uploading or failed (US-H05): the
				hidden `attachments` field only carries files that already have an R2 key.
			-->
				<button
					bind:this={sendButton}
					type="submit"
					disabled={browser && !sendable}
					aria-keyshortcuts="Control+Enter Meta+Enter"
					class="btn-primary px-4 py-1.5 text-sm"
				>
					<span aria-hidden="true">[&nbsp;</span>Send<span aria-hidden="true">&nbsp;]</span>
				</button>

				{#if !validation.valid}
					<p class="min-w-0 flex-1 text-sm text-text-muted">
						Needs a recipient and a subject or message.
					</p>
				{:else if uploading}
					<p class="min-w-0 flex-1 text-sm text-text-muted">
						Waiting for attachments to finish uploading…
					</p>
				{:else if unsettled.length > 0}
					<!--
					Nothing is in flight, so what is left is a failed upload. Say so where
					the Send button is, not only in the list.
				-->
					<p class="min-w-0 flex-1 text-sm text-text-muted">
						Remove the {unsettled.length === 1 ? 'attachment that' : 'attachments that'} failed to upload.
					</p>
				{:else}
					<p class="hidden min-w-0 flex-1 text-2xs text-text-muted sm:block">
						{shortcut} sends
					</p>
				{/if}

				<!--
				Discard (US-M03). Two steps: this reveals the real button, which submits
				the same form to `?/discard` via `formaction` — so the files picked since
				the last autosave go along and are swept too. Leaving the page needs no
				confirmation: the draft is saved, not lost.
			-->
				{#if browser && canDiscard}
					<div class="ml-auto flex items-center gap-1">
						{#if confirmingDiscard}
							<span class="text-xs text-text-primary">Discard this draft?</span>
							<button
								bind:this={confirmButton}
								type="submit"
								formaction={discardAction}
								class="act act-destroy"
							>
								Discard
							</button>
							<button type="button" class="act" onclick={() => (confirmingDiscard = false)}>
								Keep
							</button>
						{:else}
							<button
								id="discard-draft"
								type="button"
								class="act act-quiet act-danger"
								onclick={() => (confirmingDiscard = true)}
							>
								Discard
							</button>
						{/if}
					</div>
				{/if}
			</div>

			{#if form?.error}
				<ErrorMessage message={form.error} />
			{/if}
		</form>
	</section>
</div>

<style>
	/* `+ Cc` / `+ Bcc`: small secondary toggles; the `+` turns as the field is about to open. */
	.toggle {
		display: inline-flex;
		align-items: baseline;
		gap: 0.25rem;
		border: 1px solid var(--color-border);
		background: var(--color-background);
		padding: 0.25rem 0.625rem;
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		transition:
			color var(--duration-fast) var(--ease-standard),
			border-color var(--duration-fast) var(--ease-standard),
			transform var(--duration-instant) var(--ease-standard);
	}
	.toggle:is(:hover, :focus-visible) {
		border-color: var(--color-accent);
		color: var(--color-accent);
	}
	.toggle:active {
		transform: translate(1px, 1px);
	}
	.toggle:focus-visible {
		outline: none;
	}
	.plus {
		display: inline-block;
		transition: transform var(--duration) var(--ease-quart);
	}
	.toggle:is(:hover, :focus-visible) .plus {
		transform: rotate(90deg);
	}
	/* The autosave legend: "Saved" lands with a settle, so a save is felt without a toast. */
	.saved {
		display: inline-block;
		animation: fade-in var(--duration) linear;
	}
	@media (prefers-reduced-motion: no-preference) {
		.saving {
			animation: breathe 900ms var(--ease-standard) infinite alternate;
		}
	}
	@keyframes breathe {
		to {
			opacity: 0.45;
		}
	}
</style>
