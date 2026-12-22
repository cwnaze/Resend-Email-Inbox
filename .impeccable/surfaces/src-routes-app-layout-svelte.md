---
version: 1
slug: "src-routes-app-layout-svelte"
primary_target: "src/routes/(app)/+layout.svelte"
related_targets: ["src/routes/login/+page.svelte","src/routes/(app)/inbox/+page.svelte","src/routes/(app)/inbox/[threadId]/+page.svelte","src/routes/(app)/compose/+page.svelte","src/routes/(app)/contacts/+page.svelte"]
---

# Surface brief: dusk // inbox, whole app (redesign)

Scope: every screen of the app (shell, login, inbox list, thread view, compose, contacts, error and empty states). Visitor mode: **Operate**: the owner is in a task (triage, read, reply). Code-led build.

Audience and job: one owner reading and answering mail on their own domain, desktop and phone. Constraints: PRODUCT.md; standard controls; 375px with no horizontal scroll; reduced motion; email bodies stay in their sandboxed frame.

Brief (pinned by the owner, overrides any roll): ASCII only, big ASCII lettering, smooth motion rather than ASCII gimmicks, ASCII used for depth and layers (not 3D), ASCII topography with flow animation.

## Direction contract

THESIS: The inbox is a contour chart at dusk. Every surface is a landform at its own elevation, and depth is drawn the way cartographers draw it, with contour lines and hachures in ASCII characters. It refuses the category default of a flat white list with grey dividers and drop shadows.

OWN-WORLD: Hypsometric dusk ramp. Deep chart-water ground (#0d1626) rising through three bands (#132036, #1a2a45, #223655) for panels, with ochre index contours (#d9a55b) and pale chart-text (#e9e4d8). Ember (#ff8a5c) marks unread and the primary action, and sea-green (#6fd3b0) marks success. One family, Martian Mono: condensed for data, wide for display. The ornament is all characters: contour glyphs `- _ / \ | ( )`, a ramp of ` .:-=+*#%@`, and hachure shadows. Neatline rules are 1px.

STORY: The owner sees at a glance what's unread, opens it, reads it in a calm raised pane, and replies. The moving land behind the work says the place is alive without asking for attention.

FIRST VIEWPORT: Inbox at 1440. A full-bleed animated ASCII contour field sits behind everything, in two parallax layers. A top band holds the `/\/\ inbox` mark, Compose `[ Compose ]` in ember (outlined, with a faint ember wash, so it still reads as the primary button), and Contacts and Log out. Below it, a raised list plate about 820px wide (band 2) sits over the field with a hachure shadow cast down and to the right. Its head is a big extruded ASCII `INBOX` with the unread count, then search, filter tabs and the rows. Unread rows carry an ember `*`.

FORM: Pinned by the brief: an ASCII topographic chart, translated for Operate as type, palette, density and one signature move. The signature move is the live contour field that knows the panels' positions: it casts ASCII hachure shadows and occlusion around each raised plate, so the UI reads as stacked terrain. Position 1 of 1 (pinned). seed:402a2b8070029ffd. The roll ran for the record (operate, assigned index 4 of a grounded list); the owner's brief pins the direction and beats the roll, as new-work allows.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
