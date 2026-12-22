<script lang="ts">
	/**
	 * The contacts list (US-I01) — everyone the owner has corresponded with,
	 * auto-populated by the inbound webhook and the send path (US-E02/US-H02).
	 *
	 * Full-width in the shell's main pane and capped like the inbox list, so the
	 * two read as the same kind of view. US-I02 (edit) and US-I03 (add) hang off
	 * this page rather than a new one.
	 */
	import BigAscii from '$lib/ascii/BigAscii.svelte';
	import { plate } from '$lib/ascii/plate';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import AddContactForm from './AddContactForm.svelte';
	import ContactRow from './ContactRow.svelte';
	import { reveal, stagger } from '$lib/motion';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// `form` is the union of every action's failure payload, so which form the
	// message belongs to has to be decided before any other field is read —
	// hence the `intent` discriminant rather than sniffing for a key.
	const addFailure = $derived(form?.intent === 'add' ? form : null);
	const renameFailure = $derived(form?.intent === 'rename' ? form : null);
</script>

<div class="mx-auto w-full max-w-[860px] px-3 pt-5 pb-16 sm:px-6 sm:pt-9">
	<section use:plate={1} class="enter-plate flex min-h-[60vh] flex-col plate">
		<header
			class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-border px-4 pt-5 pb-4 sm:px-6 sm:pt-6"
		>
			<h1 class="w-full max-w-[640px]">
				<span class="sr-only">Contacts</span>
				<BigAscii text="contacts" split={3} />
			</h1>
			<p class="text-xs text-text-muted">
				{data.contacts.length}
				{data.contacts.length === 1 ? 'contact' : 'contacts'}
			</p>
		</header>

		<!--
		Above the list and outside the empty-state branch on purpose: adding the
		very first contact is exactly the case the empty state describes, so the
		affordance has to be there when there is nothing else on the page.
	-->
		<AddContactForm
			open={data.adding}
			maxNameLength={data.maxNameLength}
			maxEmailLength={data.maxEmailLength}
			errorMessage={addFailure?.message ?? null}
			conflictId={addFailure?.conflictId ?? null}
			submittedName={addFailure?.name ?? null}
			submittedEmail={addFailure?.email ?? null}
		/>

		{#if data.contacts.length === 0}
			<div class="flex flex-1 items-center justify-center p-8">
				<EmptyState
					message="No contacts yet"
					subCopy="Everyone you email — or who emails you — shows up here."
				/>
			</div>
		{:else}
			<ul class="flex flex-col">
				{#each data.contacts as contact, i (contact.id)}
					{@const enter = stagger(i)}
					<li class:enter-row={enter !== null} style={enter} use:reveal>
						<!--
						`editing` and the failure both come from the server: the open row is
						`?edit=<id>`, and the `fail()` payload is keyed by id so a rejected save
						can only ever annotate — and re-seed — the row it was for. It carries
						the rejected text as well as the message, so the owner gets their input
						back to correct rather than an empty field.
					-->
						<ContactRow
							{contact}
							editing={data.editingId === contact.id}
							maxNameLength={data.maxNameLength}
							errorMessage={renameFailure?.id === contact.id ? renameFailure.message : null}
							submittedName={renameFailure?.id === contact.id ? renameFailure.name : null}
						/>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>
