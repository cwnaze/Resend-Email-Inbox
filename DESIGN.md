---
name: dusk // inbox
description: A single-owner mail client drawn as a contour chart at dusk, all in ASCII.
colors:
  chart-water-deep: '#08101d'
  chart-water: '#0b1322'
  plate-band: '#142139'
  raised-band: '#1c2d4b'
  neatline: '#2c4166'
  chart-text: '#ece6d7'
  survey-gray: '#a3afc4'
  ember: '#ff8f62'
  ember-ink: '#1a0d06'
  ochre: '#e0ad62'
  sea-green: '#74d8b4'
  coral-alarm: '#ff7a93'
  field-contour: '#35507a'
  field-index: '#c8954f'
  field-far: '#22375a'
  hachure-shade: '#050b16'
  mail-sheet: '#ffffff'
  day-sunken: '#ddd5c2'
  day-ground: '#e8e2d3'
  day-plate: '#f5f1e6'
  day-raised: '#fffdf7'
  day-neatline: '#bcae8e'
  day-text: '#1b2230'
  day-muted: '#4b5466'
  day-ember: '#9f3108'
  day-ember-ink: '#fffaf2'
  day-ochre: '#784a0f'
  day-success: '#17694c'
  day-danger: '#a91d45'
  day-field-contour: '#b3a179'
  day-field-index: '#9c6420'
  day-field-far: '#cfc4a8'
  day-hachure-shade: '#8d7c58'
typography:
  display:
    fontFamily: "'Martian Mono Variable', ui-monospace, 'SFMono-Regular', Menlo, monospace"
    fontSize: '22px'
    fontWeight: 700
    lineHeight: 0.92
    fontVariation: "'wdth' 112.5"
  headline:
    fontFamily: "'Martian Mono Variable', ui-monospace, 'SFMono-Regular', Menlo, monospace"
    fontSize: '0.9375rem'
    fontWeight: 600
    lineHeight: 1.375
    fontVariation: "'wdth' 112.5"
  title:
    fontFamily: "'Martian Mono Variable', ui-monospace, 'SFMono-Regular', Menlo, monospace"
    fontSize: '0.8125rem'
    fontWeight: 600
    lineHeight: '1.3rem'
    fontVariation: "'wdth' 87.5"
  body:
    fontFamily: "'Martian Mono Variable', ui-monospace, 'SFMono-Regular', Menlo, monospace"
    fontSize: '0.8125rem'
    fontWeight: 400
    lineHeight: '1.3rem'
    fontFeature: "'tnum' 1"
    fontVariation: "'wdth' 87.5"
  data:
    fontFamily: "'Martian Mono Variable', ui-monospace, 'SFMono-Regular', Menlo, monospace"
    fontSize: '0.75rem'
    fontWeight: 400
    lineHeight: '1.125rem'
    fontVariation: "'wdth' 82"
  label:
    fontFamily: "'Martian Mono Variable', ui-monospace, 'SFMono-Regular', Menlo, monospace"
    fontSize: '0.6875rem'
    fontWeight: 400
    lineHeight: '1rem'
    letterSpacing: '0.025em'
rounded:
  none: '0px'
spacing:
  row-y: '12px'
  gutter-sm: '12px'
  plate-pad: '16px'
  gutter: '24px'
  plate-pad-lg: '24px'
components:
  button-primary:
    backgroundColor: '#ff8f621a'
    textColor: '{colors.ember}'
    typography: '{typography.title}'
    rounded: '{rounded.none}'
    padding: '6px 16px'
  button-primary-hover:
    backgroundColor: '{colors.ember}'
    textColor: '{colors.ember-ink}'
  button-secondary:
    backgroundColor: '{colors.plate-band}'
    textColor: '{colors.chart-text}'
    rounded: '{rounded.none}'
    padding: '6px 12px'
  button-bracket:
    textColor: '{colors.chart-text}'
    padding: '4px 8px'
  input:
    backgroundColor: '{colors.chart-water}'
    textColor: '{colors.chart-text}'
    typography: '{typography.body}'
    rounded: '{rounded.none}'
    padding: '6px 10px'
  nav-link:
    textColor: '{colors.survey-gray}'
    padding: '6px 10px'
  nav-link-active:
    textColor: '{colors.chart-text}'
  plate:
    backgroundColor: '{colors.plate-band}'
    rounded: '{rounded.none}'
    padding: '16px 24px'
  thread-row:
    textColor: '{colors.chart-text}'
    padding: '12px 16px'
  thread-row-hover:
    backgroundColor: '{colors.raised-band}'
  count-badge:
    textColor: '{colors.survey-gray}'
    typography: '{typography.label}'
    padding: '0 4px'
---

# Design System: dusk // inbox

## Overview

**Creative North Star: "The Contour Chart at Dusk"**

The app is a topographic sheet seen in the last light. A live ASCII contour field drifts behind everything, and every piece of the interface is a landform standing on it: square plates on a hypsometric ramp, each band one elevation higher than what it sits on, casting ASCII hachure shadows down and to the right. Depth is drawn the way cartographers draw it, in characters, never with soft shadows or 3D.

The ornament is all characters: contour glyphs, block lettering in `#`, terrace steps in `:` and `.`, `+` registration marks, `[ ]` brackets around actions and the current state. The type is one variable monospace whose width carries the voice: condensed for dense data, normal-narrow for reading, wide for display. The density is that of a working tool (Operate mode): a 13px body, hairline neatlines, rows that say sender, subject and snippet and nothing else. The moving land says the place is alive; it never asks for attention.

Dusk is the default and the product's name, whatever the OS prefers. A daylight chart (warm paper, sepia field) is the explicit alternative behind the theme toggle. The only thing that breaks the chart on purpose is the mail itself: third-party HTML sits on a white sheet set into the chart, in a sandboxed frame.

**Key Characteristics:**

- An animated two-layer ASCII contour field behind every screen, aware of the plates above it.
- Square plates on a four-band elevation ramp, with drawn hachure shadows instead of box shadows.
- One family, Martian Mono, voiced by width (82%, 87.5%, 112.5%).
- Big extruded ASCII lettering for page headings, always decorative and paired with real words.
- Ember for unread and the primary action, ochre for legends and brackets, nothing else in color.
- Every text/background pair at least 4.5:1 in both themes (the dusk minimum is 5.54).

## Colors

A hypsometric ramp of deep blue chart-water rising to slate plates, with pale chart-text, one hot ember, and an ochre legend color; the daylight chart inverts it to warm survey paper with rust and sepia.

### Primary

- **Dusk Ember** (ember; day-ember in daylight): the one hot color. It marks unread (the `*` in a row's gutter, the unread count), the primary action's text, neatline and 10% wash, the focus outline, text selection and the caret, and the hover state of links and bracketed actions. Text set on a solid ember fill uses **Ember Ink** (ember-ink / day-ember-ink).

### Secondary

- **Survey Ochre** (ochre; day-ochre): the legend color. The `[ ]` brackets around the current nav section and filter, bracketed action brackets, the `>` search prompt, field labels, the `from` / `to` / `cc` keys, the `/\/\` mark and the first terrace step of big lettering.

### Tertiary

- **Sea Green** (sea-green; day-success): success states only.
- **Coral Alarm** (coral-alarm; day-danger): errors, alerts, Retry, and the hover of destructive actions (Delete, Log out).

### Neutral

- **Deep Chart-Water** (chart-water-deep; day-sunken): the sunken band. The top band of the shell (at 85% over the field, with a 2px backdrop blur) and the search/filter strip inside the inbox plate (at 60%).
- **Chart-Water** (chart-water; day-ground): the ground. Painted on `<html>` and by the field canvas; also the fill of text inputs, which read as wells cut into a plate.
- **Plate Slate** (plate-band; day-plate): the face of every raised plate.
- **Raised Slate** (raised-band; day-raised): one band above a plate: row hover and focus, skeleton rows.
- **Neatline** (neatline; day-neatline): every 1px border, row dividers (at 70%), the scrollbar thumb, the EmptyState island, and the read-row `.` marker.
- **Chart-Text** (chart-text; day-text): primary text.
- **Survey Gray** (survey-gray; day-muted): secondary text, read rows, timestamps, snippets, inactive nav and tabs.
- **Field inks** (field-contour, field-index, field-far, hachure-shade, and their day- pairs): read by the canvas at runtime, never used as Tailwind utilities. Near contours in field-contour, every fifth (index) contour and spot elevations in field-index, the dotted far layer in field-far, and the solid footprint under hachures in hachure-shade.
- **Mail Sheet** (mail-sheet): the white page under third-party mail HTML, in both themes.

### Named Rules

**The Hypsometric Rule.** A surface's color is its elevation: sunken < ground < plate < raised. Anything lifted is one band higher than what it sits on; no surface takes a color from outside the ramp.

**The Ember Is Rare Rule.** Ember means "unread" or "do this". It appears on the unread marker and count, the one primary action per screen, focus, selection and hover; it never fills a block at rest.

**The White Sheet Rule.** Mail HTML stays on a white sheet in a sandboxed frame in both themes, set into the chart with a neatline. Third-party mail assumes a white page; the app's styling stops at the frame.

**The 4.5 Floor Rule.** Every text/background pair is at least 4.5:1 in both themes (dusk minimum 5.54, daylight minimum 4.55). Recheck any new pair before it ships.

## Typography

**Display Font:** Martian Mono Variable at 112.5% width (with ui-monospace, SFMono-Regular, Menlo)
**Body Font:** Martian Mono Variable at 87.5% width
**Label/Mono Font:** Martian Mono Variable at 82% width for dense data

**Character:** One self-hosted variable monospace for everything; width, not family, carries the voice. Tabular numerals are on globally, so times and counts line up down the list.

### Hierarchy

- **Display** (700 face over 300 terraces, fluid: the smaller of a per-use max, 22px by default and 44px for the login greeting, and the size that fits the container; never below 9px; line-height 0.92): big ASCII lettering for page headings (INBOX / STARRED / SENT / ARCHIVE / TRASH, COMPOSE / REPLY / FORWARD, CONTACTS), the login greeting HELLO and the thread 404.
- **Headline** (600, 15px, 1.375, wide): the subject at the head of a conversation. Wide and balanced, because subjects are dynamic and must stay legible type, never lettering.
- **Title** (600, 13px): sender names, empty-state messages, the wordmark (bold, wide), primary buttons.
- **Body** (400, 13px, 1.3rem line): the base of the app. Plain-text mail bodies use the same size at a relaxed 1.625 line, capped at 68ch.
- **Data** (400, 12px, condensed 82%): snippets, addresses, filenames, the `from / to / cc` block. Controls, nav, tabs and meta use 12px at the body width.
- **Label** (400, 11px, 0.025em, uppercase, ochre): form field labels and the Attachments heading. 11px also sets timestamps and count badges, unspaced and in sentence case.

### Named Rules

**The One Family Rule.** Martian Mono only. Voice changes by width (82% data, 87.5% body, 112.5% display) and weight, never by a second family.

**The Lettering Is Decor Rule.** Big ASCII lettering is `aria-hidden`, and the real words sit beside it in an `sr-only` span inside the heading. It is for static page names only, never dynamic text. It never drops below 9px a glyph: a word that would have to stacks over two lines at a syllable `split` (`COM` / `POSE`).

## Layout

Pages are a single centered plate on open ground: `max-width: 860px`, with 12px side gutters on a phone and 24px from `sm` (640px) up, 20px above (36px from `sm`) and 64px below. The shell is a 56px top band over a scroll container (`<main data-scroll-root>`, which the field reads for scroll parallax); the band and the pane are transparent, so the field shows everywhere a plate is not. Plates pad 16px on a phone and 24px from `sm`.

A conversation renders each message as its own plate, separated by a 28px gap, so the thread reads as stacked terraces with shadows between. The inbox plate holds, top to bottom: the lettering head with counts, a sunken search and filter strip, then hairline-divided rows (12px vertical, a 1.5rem gutter column for the unread marker that keeps its width either way, so marking a thread read never shifts text). Reading measure is 68ch for plain text and 72ch for the mail frame.

Everything works at 375px with no horizontal scroll: the wordmark collapses to the `/\/\` mark under `sm`, the theme toggle shortens to `[)]` / `[*]` under `md`, and big lettering stacks rather than shrinking past 9px. The login is the one screen that is all chart: a 420px column with the HELLO lettering over a time-of-day greeting and a single lifted plate.

## Elevation & Depth

Depth is drawn, not shaded. There is no CSS `box-shadow` anywhere. An element becomes terrain with `use:plate={level}`: the field fades its contours within 96px of the plate (occlusion) and casts a hachure shadow on the ground, `1 + level` cells to the right and `level` rows below, a solid footprint in hachure-shade overlaid with glyphs graded `/ : .` from the edge outward. Faint `+` registration marks sit at the plate's three lit corners. Level 1 is a page's plate, level 2 something lifted above it (the login card), level 0 an occluder that casts nothing (the login lettering). Shadows are drawn only outside plates, so a plate nested in a plate casts nothing visible.

The field itself has two parallax layers: a far layer of small dotted contours (10px, slow drift, little parallax) and a near layer of direction glyphs `- \ | /` (14px, faster drift, more parallax) whose every fifth line is an ochre index contour, with occasional spot-elevation labels (`500 + level x 20`, spaced so they never stutter). The glyph lattice is anchored in world space and glides sub-pixel, so motion is smooth rather than cell-snapping. Frames are capped at 30 fps (24 under 700px wide), nothing runs in a hidden tab, and under reduced motion a single still frame is drawn and redrawn only on resize, scroll, theme or plate change.

### Named Rules

**The Drawn Depth Rule.** Elevation comes from the ramp color plus the field's hachures via `use:plate`. Never add a CSS box shadow, blur glow or gradient to lift something.

**The Open Ground Rule.** The ground color lives on `<html>`, and the field is a fixed canvas at `-z-10`. No page, shell or body element may paint a full-page background, or the field disappears.

## Motion

Everything that moves on the chart settles the same way: down and to the right, toward its shadow, on the exponential ease-out (`cubic-bezier(0.16, 1, 0.3, 1)`), in transform and opacity, with exits faster than arrivals. Motion explains arrival, state and feedback; it never makes the owner wait, and nothing blocks input.

- **Tokens** (`layout.css`): `--duration-instant` 90ms (press), `--duration-fast` 140ms (hover, state), `--duration` 200ms (routine change), `--duration-slow` 320ms (reveal, overlay), `--duration-enter` 420ms (a row arriving), `--duration-focal` 620ms (a plate landing, the lettering inked); `--ease-standard` (arrivals), `--ease-quart` `cubic-bezier(0.25, 1, 0.5, 1)` (hover glides), `--ease-exit` `cubic-bezier(0.7, 0, 0.84, 0)` (leaving); `--stagger` 26ms.
- **The focal moment, per page:** the heading's big lettering is inked like a plotter drawing the sheet. A faint `+` pencil draft of the letters is there first, the face is inked over it one glyph column at a time, left to right (280 to 520ms by word length), and the terrace steps slide out from behind the inked face.
- **A plate lands** (`.enter-plate`): the face settles from 4px left and 8px up, where the light comes from, over 620ms while it fades in over 200ms, and the field draws its hachure shadow from two levels higher down to its own as it inks in, so the plate reads as coming down onto the chart. A thread's message plates land one after another (90ms apart, capped at three).
- **Rows are printed onto a plate** (`.enter-row`): a 5px settle and fade over 420ms, staggered 26ms, at most ten steps, and only the first sixteen rows (a page appended by Load more staggers from its own first row).
- **Scroll reveal** (`use:reveal`): content below the fold waits transparent and 8px low, and rises in over 320ms as it scrolls within 32px of view, staggered 30ms within the batch that arrives together. It runs once per element through one shared IntersectionObserver. Nothing is hidden up front: an element only waits once a script has seen it off screen.
- **Route changes** are a view transition of `<main>` alone: the bands and the field stay live, the old page lifts off (130ms, 3px right and 6px down, fading), and the new page makes its own entrance. Same-page changes (filter, search, Load more, a refresh) get none; the rows answer those. The theme toggle cross-fades the whole sheet, field included (320ms).
- **The survey line:** a navigation slower than 150ms draws a 1px ochre line under the bands, sweeping until the page arrives (a steady line under reduced motion).
- **The field surfaces** on its first drawn frame, fading in over 620ms rather than popping in at hydration.
- **Reduced motion:** movement goes, meaning stays. Entrances become a 200ms fade in place, reveals never wait, there is no view transition or ink sweep, the field is a still frame, hover and press keep their color changes (the primary fill appears rather than wipes), and indefinite loops stop.

### Named Rules

**The Settle Rule.** Every arrival settles toward its shadow, down and right, on the exponential ease-out. Nothing bounces, flies in from an edge, or scales up from nothing.

**The Never Wait Rule.** No entrance blocks input or delays content: rows are readable within 400ms, staggers cap, and anything hidden for a reveal is off screen while it waits.

## Shapes

Everything is square: every radius token is 0, like a chart's neatlines. Plates, inputs, buttons, badges and the mail frame all carry a 1px neatline border; row and section dividers are the same hairline at 70%. Silhouettes come from characters, not geometry: the `/\/\` mark, `[ ]` brackets, the EmptyState's small ASCII contour island, and the terraced `#` lettering.

### Named Rules

**The Neatline Rule.** Corners are 0 and every edge is a 1px line. No rounded corners, pills or circles, anywhere.

## Components

### Buttons

Bracketed and outlined, never filled at rest.

- **Shape:** square (0px), 1px border.
- **Primary:** ember text and ember neatline over a 10% ember wash, set in 600 weight, the label wrapped in `aria-hidden` brackets: `[ Compose ]` in the shell (12px, 6px by 12px), `[ Send ]` on compose and the login actions (13px, 6px by 16px; full-width 10px by 16px on login). One per screen.
- **Hover / Focus:** the solid ember fill is inked in from the left (a scaled layer, 200ms on the quart ease) and the text turns ember-ink. Focus gets the same fill plus the global 1px ember outline at a 2px offset. **Press** sinks the face 1px down and right, toward its shadow.
- **Disabled:** the border drops to neatline, the wash clears, and the text goes survey gray.
- **Secondary** (`.btn`): Search, Load more, Retry, Attach, Load images: a plate-colored face with a neatline (12px, 6px by 12px); hover and focus lift it to the raised band and turn border and text ember (`.btn-danger`, Retry, fills coral); press sinks it 1px toward its shadow.
- **Bracketed text actions** (`.act`): Reply, Forward, Delete, Undo, Show, Clear, Edit, Cancel, the theme toggle: plain 12px text with ochre `[ ]` drawn as generated content (empty alt text, so only the word is announced). On hover or focus the word and brackets turn ember and the brackets breathe outward 0.3em; on press they snap shut. `act-quiet` rests in survey gray, `act-danger` turns coral (Delete, Trash), `act-accent` rests in ember (Undo, Add contact), and `act-destroy` is the confirmed destructive act: a coral outline that fills.
- **Text links** (`.link-hachure`): `<-- Inbox`, Back to inbox, Request a new code, Plain-text version: survey gray; on hover or focus they turn ember, a run of hachure `/` is drawn under them from the left (320ms), and a leading arrow steps the way it points.

### Chips

- **Count badge:** an 11px survey-gray number in a 1px neatline box, 0 by 4px, beside the sender when a thread has more than one message.

### Cards / Containers

- **Corner Style:** square (0px).
- **Background:** plate-band face (`plate` utility), registered with `use:plate`.
- **Shadow Strategy:** drawn hachures on the field; see Elevation & Depth.
- **Border:** 1px neatline.
- **Internal Padding:** 16px on a phone, 24px from `sm`.

### Inputs / Fields

- **Style:** a ground-colored well with a 1px neatline, 0px radius, 13px text, 6px by 10px. The search box adds an ochre `>` prompt. Labels are 11px uppercase ochre above the field.
- **Focus:** the border turns ember (the field's own `outline` is suppressed only because the border carries focus).
- **Error / Disabled:** the message below in coral with `role="alert"` on the text node.
- **Code entry (login):** wide, 600 weight, centered, tracked at 0.45em, with a neatline-colored `000000` placeholder.

### Navigation

- **Top band:** sunken at 85% with a 2px backdrop blur and a neatline beneath; 56px tall. Links are 12px survey gray, hover chart-text; the current section is chart-text inside ochre `[ ]` brackets with `aria-current="page"`. The brackets are always there, folded in and transparent: hover or focus slides them in at 55% (a preview of "you'd be here"), and the current one holds them solid. Filter tabs (All / Unread / Read) use the same bracket treatment in 600 weight. Log out takes the nav treatment in coral. The `/\/\` mark is a wave seen through a four-glyph window; on hover it slides one glyph along (`\/\/`).
- **Mailbox band:** a thinner (40px) sunken band under the top band, 60% with the same blur, listing Inbox, Starred, Sent, Archive, Trash with the nav-link bracket treatment; the Inbox's unread count sits beside its word in ember 600.
- **Theme toggle:** `[night]` / `[day]` from `md` up, `[)]` / `[*]` below, survey gray to chart-text on hover.

### Thread Row

A hairline-divided row, not a card: sender and time, then subject, then a condensed muted snippet. Unread rows carry an ember `*` in the gutter (with an `sr-only` "Unread.") and full-weight chart-text; read rows step down to survey gray with a neatline `.` marker. Hover and keyboard focus lift the row to raised-band alike: the date fades and the row actions slide in over it from 8px right, each glyph rising 1px under the pointer and sinking on press; the message-count chip's neatline warms. Pressing the row sinks it halfway back to the plate. The `[ ]` select box sits on the sender's line; its brackets close in a hair on hover, and a check inks the `x` in from a size larger. The header's "N unread" is the real count for the mailbox and search, not just the rows loaded.

### Toast

One at a time, bottom-left (full-width with 12px gutters on a phone): a raised-band slip with a neatline, lifted with `use:plate={2}`. An ochre `>` prompt, the message in 13px chart-text (coral for failures), a bracketed ember `[Undo]`, and a muted `x`. The countdown is a 1px ochre line draining along the bottom edge, paused on hover or focus and not drawn under reduced motion. It enters with a 10px rise over 200ms while its hachure shadow lands with it; the `x` turns a quarter on hover.

### Star Flag

Starred is a `|>` survey flag planted on the chart, never `*` (which means unread): ochre when starred, a neatline ghost when not, brightening to survey gray on row hover. Starring plants it: the flag drops in from 5px above (320ms).

### Destructive Confirmation

Delete forever and Empty trash open their question in place (a disclosure, never a modal) on a raised slip under the control, with `[Cancel]` and a coral-outlined `[Delete forever]` that fills on hover.

### Big ASCII Lettering

A 5-row `#` block font, extruded down and to the right by two terrace steps: ochre `:` under the face, then a 60% muted `.`, both at weight 300 under a bold face. On mount it is inked (see Motion): a neatline `+` draft, the face inked over it column by column, then the steps slide out from behind it (520ms, 50ms stagger). The face never moves, and reduced motion shows it all at once. Three blank columns between letters keep one letter's terrace off the next.

### Contour Field

The signature component: see Elevation & Depth. Mounted once in the root layout as a fixed, `aria-hidden`, pointer-events-none canvas.

### Empty, Loading, Error

- **Empty:** a small neatline-colored ASCII contour island above a 13px 600 message and optional 12px muted sub-copy (max 42ch). The island is surveyed in, contour by contour from the outside in, then the words settle.
- **Loading:** rows shaped like thread rows (the box and gutter columns, then sender and time, subject and snippet as raised-band bars at the row's own padding), with hairline dividers, pulsing only under `motion-safe`. A slow navigation shows the survey line.
- **Not found:** an unknown URL gets the chart too: the status in ember lettering on a plate, "Nothing is charted here", and Back to inbox.
- **Error:** coral text, `role="alert"` on the message, an optional Retry.

## Do's and Don'ts

### Do:

- **Do** put every page's content on a square plate registered with `use:plate={1}`, and lift only what truly stands higher to `use:plate={2}`.
- **Do** mark the current state and actions with ASCII brackets (`[Inbox]`, `[All]`, `[Reply]`), brackets `aria-hidden` and ochre.
- **Do** make the primary action an ember outline over a 10% ember wash that fills on hover: `[ Compose ]`, `[ Send ]`.
- **Do** pair every big ASCII heading with an `sr-only` span carrying the real words, and pass a syllable `split` for words that may stack.
- **Do** use the 82% condensed width for snippets, addresses and filenames, and 112.5% only for display.
- **Do** keep dusk as the default whatever the OS prefers, and recheck 4.5:1 for every new text/background pair in both themes.
- **Do** keep state transitions at 90ms to 320ms and entrances at 420ms to 620ms on the motion tokens, use the shared primitives (`.enter-plate`, `.enter-row` with `stagger()`, `use:reveal`, `.act`, `.btn`, `.btn-primary`, `.link-hachure`, `.well`) rather than ad hoc keyframes, give every hover an equal keyboard-focus state, and put any indefinite animation behind `motion-safe`.

### Don't:

- **Don't** use CSS box shadows, glows or gradients for depth; the field draws the hachures.
- **Don't** round any corner or use pills and circles.
- **Don't** fill a button with solid ember at rest.
- **Don't** paint a full-page background on a page, the shell or the body; the ground lives on `<html>`.
- **Don't** set dynamic text (subjects, names) in big ASCII lettering.
- **Don't** restyle mail HTML into the dark theme; it stays on its white sheet in the sandboxed frame.
- **Don't** add a second typeface, or icon fonts and SVG icons where a character will do.
- **Don't** animate layout properties, hide content that is on screen until a script runs, or add a page-load sequence the owner has to wait through.
