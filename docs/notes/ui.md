# UI: the contour chart (tokens, field, plates, lettering), app shell, shared components

The 2026-12 redesign replaced "Dusk Terminal" with **dusk // inbox as a contour chart at dusk**: all-ASCII ornament, a live ASCII topographic field behind everything, raised plates that cast ASCII hachure shadows on it, and big extruded ASCII lettering for page headings. `DESIGN.md` is the system of record. The surface brief (`.impeccable/surfaces/`) holds the direction contract, and `PRODUCT.md` holds product truth. Run the `impeccable` skill for any UI change.

## Design tokens

- All tokens live in `src/routes/layout.css`, in Tailwind v4's CSS-first `@theme` (there is no `tailwind.config.*`). Raw values are `--dt-*` custom properties, and `@theme` maps Tailwind's namespaces onto them (`--color-surface: var(--dt-surface)`). **Never give a `@theme` key and its raw value the same name**: a self-reference makes the property invalid.
- **Hypsometric ramp:** each band is one elevation higher: `sunken` < `background` (the ground) < `surface` (a plate's face) < `raised` (hover, or something lifted inside a plate). `border` is the neatline. `accent` (ember) marks unread and the primary action, with `accent-ink` as text on it. `accent-secondary` (ochre) is for legends, labels and brackets. There are also `success` and `danger`. The field's own colours are `--dt-field-contour`, `--dt-field-index`, `--dt-field-far` and `--dt-hachure` (no Tailwind utilities; the canvas reads them at runtime).
- **Themes:** dark ("dusk") is the default **whatever the OS prefers**, because it is the product's name and scene. `[data-theme='light']` is the "daylight chart". `src/lib/theme.svelte.ts` and the pre-paint script in `src/app.html` share the `dusk-terminal-theme` localStorage key (kept for continuity). `toggleTheme` treats "no explicit choice" as dark. Every text/background pair is at least 4.5:1 in both themes; recheck when you add a pair.
- **Type:** one family, **Martian Mono** (`@fontsource-variable/martian-mono`, weight 100-800 and width 75-112.5%, self-hosted). `font-sans` and `font-mono` both resolve to it. Width carries the voice: the body is 87.5%, the `stretch-condensed` utility (82%) is for dense data (snippets, addresses, filenames), and `stretch-wide` (112.5%) is for display. Fixed rem scale: `text-2xs` 11px, `xs` 12px, `sm` 13px (body), `base` 15px. Tabular numerals are on globally.
- **Shape:** every radius token is 0. Plates are square, like a chart's neatlines. The `plate` utility gives a plate's face and neatline.
- **Motion:** `duration-fast` 140ms, `duration` 200ms, `duration-slow` 320ms, and `ease-standard` = `cubic-bezier(0.16, 1, 0.3, 1)` (exponential ease-out; no bounce). A global `prefers-reduced-motion` block collapses transitions and animations.
- **Browser surfaces are themed:** selection (ember), caret, a single focus style (a 1px ember outline at a 2px offset), scrollbars and placeholder. Don't suppress `:focus-visible` with `outline-none` unless the control shows focus another way (the search box does it with its border).

## The contour field (`src/lib/ascii/`)

- `TopoField.svelte` is mounted **once**, in the root `+layout.svelte`: a fixed full-screen `<canvas>` at `-z-10`, `aria-hidden`, with no pointer events. **The ground colour lives on `<html>`, not `<body>`**: a body background would paint over a negative-z canvas. So no page or shell element may paint a full-page background (the old login's `bg-background` would hide the field).
- `field.ts` draws two layers: **far**, dotted supplementary contours (small, dim, slow), and **near**, contours drawn with direction glyphs `- \ | /`, with every fifth line an ochre index contour. Contours are rasterized **in cell units**, one glyph per step along the line (in pixels, a diagonal crossing these tall cells comes out as `///`). The glyph lattice is anchored in world space and glides sub-pixel as the field drifts, so the motion is smooth rather than characters snapping. Each layer gets pointer parallax and a fraction of `<main data-scroll-root>`'s scroll.
- **Plates:** `use:plate={level}` (from `plate.ts`) registers an element. The field fades contours approaching it (occlusion) and casts a hachure shadow down and to the right whose depth grows with `level` (1 = a page's plate, 2 = lifted, as on the login). The plate still needs its own face (the `plate` utility). Shadows are drawn only **outside** plates, so a plate nested inside another casts nothing visible.
- **The plate registry lives on `globalThis`**, not in a module-level `Set`. After a hot update Vite can hand `field.ts` to its two importers (`plate.ts`, `TopoField.svelte`) as two module instances, and the field then read an empty registry: no shadows and no occlusion, with no error. Don't move it back.
- **Ornament on the chart:** plate shadows are hachures graded `/ : .` away from the edge, `1 + level` cells to the right and `level` rows below. Faint `+` registration marks sit at a plate's lit corners. A few contours carry a spot elevation (`500 + level × 20`); a label is dropped when the same value is within 220px, or any label within 72px, so they never stutter. `use:plate={0}` is an occluder with no shadow (the login lettering).
- **Budget:** glyphs are blitted from a pre-rendered atlas, the height map is sampled once per lattice point, and frames are capped at 30 fps (24 under 700px wide). It stops while the tab is hidden. With `prefers-reduced-motion` it draws one still frame and redraws only on scroll, resize, theme or plate change. Measured: 60 rAF/s and zero long tasks at 1440 and 1920 wide, and on a phone under 4x CPU throttling. Keep it that way: no per-cell `fillText`, and no work that scales with the page rather than the viewport.

## Big ASCII lettering

- `BigAscii.svelte` with `font.ts`: a 5-row `#` block font (A-Z, 0-9 and a few marks) extruded two terrace steps down and to the right, ochre `:` then a muted `.`. It is decorative (`aria-hidden`), so the heading's words go in an `sr-only` span beside it: `<h1><span class="sr-only">Inbox</span><BigAscii text="inbox" /></h1>`.
- It never renders below 9px a glyph: a word that would have to shrink further **stacks over two lines**, broken at `split` (pass the syllable, e.g. `split={3}` gives `CON`/`TACTS`, `COM`/`POSE`, `FOR`/`WARD`; the default is the middle). There are three blank columns between letters, so one letter's terrace never lands on the next one. The steps are set light (300) under a bold face.
- It sizes itself to its container (a wrapper with `container-type: inline-size`; an element can't query its own container), capped at `max` px. Give it a width (`max-w-[540px]`, or `w-full`) rather than letting it run wide. On mount the terrace step slides out from behind the face once; reduced motion skips the slide.
- Used for page headings (INBOX, COMPOSE / REPLY / FORWARD, CONTACTS), the login greeting (HELLO, with a time-of-day line under it set on the client) and the thread 404. **Not** for dynamic text such as subjects: legibility first.

## Mail bodies

- `src/lib/inbox/srcdoc.ts` keeps the sandboxed mail document **light in both themes** (third-party HTML assumes a white page). The redesign only added `padding: 16px 18px` on its body, and `scrollHeight` still sizes the frame. The iframe carries a neatline border, as a light sheet set into the chart.

## App shell

- `src/routes/(app)/+layout.svelte`: a sunken, slightly translucent top band (the `/\/\ inbox` mark, which is the glyph alone under `sm` so the bar fits 375px; the **Inbox / Contacts** nav, where the current section gets ochre `[ ]` brackets and `aria-current="page"`; **`[ Compose ]`**, the shell's primary action: ember text and neatline over a 10% ember wash that fills on hover, the same treatment as `[ Send ]` and the login buttons; the theme toggle, `[night]`/`[day]` from md up and a compact `[)]`/`[*]` on a phone; and Log out) over `<main data-scroll-root>`, the scroll container the field reads for parallax. The band and main are transparent over the field; pages put their content on plates.
- **Mailbox band (US-M01):** under the top band, a thinner sunken band (`nav[aria-label=Mailboxes]`, 40px) lists `MAILBOXES` with the same `.nav-link` bracket treatment and the Inbox unread count in ember (`mailboxCounts` from the layout load, overridden by the thread page's post-mark-read recount). It is on every `(app)` route and brackets a mailbox only in the mail section. The top band's `Inbox` link moved into it; Contacts stays up top. It scrolls sideways inside itself if a mailbox is ever added that outgrows 375px, so the page never does (five fit today with room to spare).
- Pages center a plate at `max-w-[860px]` with `px-3 sm:px-6` gutters. A conversation renders **each message as its own plate**, separated by a gap, so the thread reads as stacked terraces with shadows between.
- US-J02's placeholder search and thread-list column both left the shell (US-F04, US-F01): they belong to the inbox subtree, and `/contacts` must not inherit them. Compose (US-H01) and Contacts (US-I01) stay because every route offers them from the same place.
- **An `sr-only` (absolutely positioned) element needs a positioned ancestor inside `<main>`.** Without one it escapes the scroll container and stretches the document past the viewport (compose's hidden file input made the page 107px taller than the screen on a phone). `AttachmentField`'s wrapper is `relative` for this.
- The shell's logout button is the **first `form` and first `button[type=submit]` in the document**, so a page-level check must scope its selectors (the compose form carries `id="compose-form"` for exactly this reason).
- **Any internal `<a href="/...">` (or programmatic navigation) must wrap the path in `resolve(...)` from `$app/paths`**, or `svelte/no-navigation-without-resolve` fails lint.

## Shared components

- `src/lib/components/` is the home for shared, feature-agnostic UI components: `ThemeToggle.svelte` (US-J01, now `[night]` / `[day]`), and `EmptyState.svelte` / `Skeleton.svelte` / `ErrorMessage.svelte` (US-J03, implementing the design system's Empty/Loading/Error rules from `tasks/prd-ui-ux.md`). Feature-specific components should live under their own route/feature folders instead; only put something here if more than one feature will use it.
- `EmptyState` takes `message` (required) + optional `subCopy`, and draws a small decorative ASCII contour island above them; `Skeleton` takes `rows` (default 3) and renders that many pulsing `bg-raised` rows; `ErrorMessage` takes `message` (required) + optional `onRetry` and renders in `text-danger`, showing a Retry button only when `onRetry` is passed. All three are demoed on `/dev/tokens` under "Shared states" — extend that section (don't build a parallel demo page) when adding more shared components.
- Accessibility contract for these three: `Skeleton`'s pulse uses `motion-safe:animate-pulse` so it stops under `prefers-reduced-motion` (use `motion-safe:` for any future indefinite animation, not bare `animate-*`). `Skeleton` carries `role="status" aria-label="Loading"` itself, but **the consumer** is responsible for putting `aria-busy="true"` on the container whose content the skeleton is standing in for, and dropping it when real content arrives — do that in every consuming story (US-F01, US-G01, US-H01, US-I01) rather than inventing a per-caller convention. In `ErrorMessage`, `role="alert"` sits on the inner message `<span>`, not the flex wrapper, so the Retry button isn't read out as part of the alert announcement — keep live-region roles on the text node when a control sits beside it.
- When demoing/QAing a `bg-surface`-toned component (like `Skeleton`), wrap it in a `bg-background` container, not another `bg-surface` — same-tone nesting makes it visually disappear. Real usage in an actual list won't have this problem since the page background provides the contrast.

## Toast (US-M01)

- `src/lib/components/toast.svelte.ts` is the state, `Toaster.svelte` the view, mounted **once** in `(app)/+layout.svelte`. The whole API:

  ```ts
  import { toast } from '$lib/components/toast.svelte';
  toast.show('Archived.', { action: { label: 'Undo', run: () => undo() } });
  toast.show('Couldn’t archive. Try again.', { tone: 'danger' });
  toast.show('Saved.', { duration: 3000 }); // default 7000ms
  toast.dismiss(); // or dismiss(id) to close only if that toast is still up
  ```

  **One toast at a time**: `show` replaces whatever is up (a status line, not a stack). The action button shows busy while `run` settles, then closes the toast, so `run` shows its own follow-up toast ("Undone.") if it has news. For thread ops, use `announceThreadOp(op, ids)` from `lib/inbox/thread-action-client.ts` rather than building the Undo by hand.

- Look: a slip one band above the plates (`bg-raised`, neatline, `use:plate={2}`), bottom-left from `sm`, full-width with 12px gutters on a phone; an ochre `>` prompt, the message, `[Undo]` in ember, `x` to dismiss. The countdown is a 1px ochre line draining along the bottom edge (not drawn under reduced motion). Hover or focus inside pauses the timer and the line.
- Accessibility: the message is announced from an always-mounted `role="status"` region (a live region must exist before its text changes); the buttons sit outside it, the visible text is `aria-hidden` to avoid a double read. Focus is never moved to the toast.

## ConfirmAction (US-M01)

- `src/routes/(app)/inbox/ConfirmAction.svelte`: a destructive action behind an in-place question, used by Empty trash and Delete forever. A `<details>` disclosure, not a modal: works with JS off, Escape or Cancel closes it and refocuses the control. The question sits on a raised slip anchored to the control's right edge (`align="left"` for a control at the start of a row), `min(22rem, 100vw - 2rem)` wide, so place the control where that slip fits at 375px (the list's sits `ml-auto`). The confirm button is the coral outline that fills on hover. It posts `confirm=yes`, which the server requires.
