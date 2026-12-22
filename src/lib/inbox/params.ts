// Query-string plumbing shared by every inbox list-state param (US-F04).
//
// Pure like `format.ts` / `filter.ts` — no env, no db, no DOM.
//
// FR-3 requires the filter and the search query to be representable in the URL
// *at the same time*, which means no control may rebuild the query string from
// scratch: each one has to edit its own param and leave the rest alone. Both
// `inboxFilterSearch` and `inboxSearchSearch` are thin wrappers over this
// function, so a third list-state param gets that property for free — write it
// here rather than assembling `?a=…&b=…` at a call site.

/**
 * The `search` string for a link that sets `param` to `value`, preserving every
 * other param in `current`.
 *
 * A `null` value (or one that is the param's default) **deletes** the param
 * instead of writing an empty one, keeping the default view's URL clean.
 */
export function withListParam(
	current: URLSearchParams,
	param: string,
	value: string | null
): string {
	const params = new URLSearchParams(current);
	// Any change to what the list shows starts it again from the newest thread
	// (US-M05): a `?through=` cursor from one search means nothing in another.
	if (param !== LIST_THROUGH_PARAM) params.delete(LIST_THROUGH_PARAM);
	if (value === null || value === '') {
		params.delete(param);
	} else {
		params.set(param, value);
	}
	const search = params.toString();
	return search === '' ? '' : `?${search}`;
}

// ---------------------------------------------------------------------------
// Keyset paging (US-M05)
// ---------------------------------------------------------------------------

/**
 * `?through=<cursor>`: show every thread from the newest down to and including
 * the one the cursor names, **plus one more page** after it. "Load more" is a
 * plain link that sets it to the current last row, so the URL always describes
 * the whole list on screen: a refresh, an invalidation after a thread action
 * and a back-navigation all reproduce it, and with JS off the link still works.
 */
export const LIST_THROUGH_PARAM = 'through';

/** A position in the list's `last_message_at desc, id desc` order. */
export type ListCursor = { lastMessageAt: number; id: string };

export function encodeListCursor(cursor: ListCursor): string {
	return `${cursor.lastMessageAt}.${cursor.id}`;
}

/**
 * Narrows an untrusted `?through=` value; anything malformed is "no cursor"
 * (the first page) rather than a 400, like every other list param.
 */
export function parseListCursor(value: string | null | undefined): ListCursor | null {
	const match = /^(\d{1,15})\.([A-Za-z0-9-]{1,64})$/.exec(value ?? '');
	if (!match) return null;
	return { lastMessageAt: Number(match[1]), id: match[2] };
}

/** The `search` string for "Load more": the current params plus the new cursor. */
export function loadMoreSearch(current: URLSearchParams, last: ListCursor): string {
	return withListParam(current, LIST_THROUGH_PARAM, encodeListCursor(last));
}
