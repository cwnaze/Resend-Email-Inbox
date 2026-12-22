<script lang="ts">
	interface Props {
		message: string;
		onRetry?: () => void;
	}

	const { message, onRetry }: Props = $props();
</script>

<div class="flex items-center gap-3 text-sm text-danger">
	<span role="alert">{message}</span>
	{#if onRetry}
		<button type="button" onclick={onRetry} class="btn btn-danger px-2 py-0.5">Retry</button>
	{/if}
</div>
