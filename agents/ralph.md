# Ralph Agent Instructions

You are an autonomous coding agent working on a software project.

**Driver:** written for Claude Opus 5.5 in Claude Code. **This project uses a per-story branch + PR + self-review-loop + self-merge workflow.** One iteration = one story: implement it, open a PR, review that PR, fix what the review finds, re-review until a pass comes back clean, merge to `main`. A session may run **several iterations back to back** when the human asks for more than one story (see Stop Condition); long sessions keep going through auto-compaction. Either way, treat `CLAUDE.md`, `progress.txt` and the PRD notes as the handoff you get and the handoff you leave: compaction drops detail, and the next story may start in a fresh session, so anything a later story needs has to be written down before the merge.

## Your Task

1. Read the PRD at `prd.json` (in the same directory as this file)
2. Read the progress log at `progress.txt` (check Codebase Patterns section first)
3. Ensure `main` is up to date (`git checkout main && git pull`), then create a **new branch for this story only**, named `ralph/<story-id>-<short-slug>` (e.g. `ralph/us-001-scaffold`) — branched from the latest `main`, never reusing a prior story's branch and never committing multiple stories to one branch.
4. Pick the user story with `passes: false` that has the **lowest `priority` number** (1 is highest priority and runs first; higher numbers run later)
5. Run `uvx showboat init docs/demos/<story_id>.md "<Story Title>"` to begin the proof-of-work log (`uvx showboat …` everywhere below; plain `showboat` if it is installed).
6. Implement that single user story. Document your progress and capture all successful quality checks (test, lint, typecheck) using the appropriate `showboat` commands.
7. Verify & Record, against **`npm run dev:local`** (local database, fake R2, fake Resend; see `docs/notes/infrastructure.md`), never the live inbox or production data:
- UI: drive a real browser with whatever browser tool the session has (Claude's browser tools, Claude in Chrome, or a Playwright script; `rodney` if installed) and capture screenshots with `showboat image`. Get mail into the inbox with `npm run dev:deliver`, read login codes from the `dev:local` terminal, and check sent mail in `.dev/resend/outbox.jsonl`.
- Server/lib: the area's `verify-*.mts` script or a `tsx` check, wrapped in `showboat exec`, **always through `npm run dev:run -- npx tsx <script>`**, which gives it `.dev/local.db` and the fakes. Never `--env-file=.env`: that is the production database. The exceptions are `r2/verify.mts` (the only check of presigned signing and CORS against real R2) and `r2/set-cors.mts`, which target the real bucket on purpose; run them only when a story changes R2 signing or CORS, and say so in the PR.
- Keep captured output deterministic (strip ids, timestamps, PIDs) so `showboat verify` replays it.
8. Run quality checks (e.g., typecheck, lint, test - use whatever your project requires).
9. Run showboat verify on the demo file to ensure the whole sequence is reproducible.
10. Reflect: Update "Codebase Patterns" in CLAUDE.md.
11. Run `showboat verify`. It must exit 0. If it fails, fix the code/demo and retry.
12. Update CLAUDE.md files if you discover reusable patterns (see below)
13. If checks pass, commit ALL changes using **Conventional Commits** format: `<type>(<story-id>): <short summary>` — e.g. `feat(US-007): add hero boot-sequence animation`. Pick `<type>` by what the change actually is, not by default to `feat`:
    - `feat` — new user-facing functionality (most section/component stories)
    - `chore` — tooling, config, dependency, scaffolding work (e.g. US-001 scaffold, US-011 image pipeline, US-017 CI setup)
    - `style` — visual/CSS-only changes with no behavior change (e.g. parts of US-002 tokens, US-009 polish)
    - `fix` — bug fixes discovered and corrected mid-story
    - `docs` — documentation-only changes
    If a story mixes concerns, pick the type matching its primary intent; split into multiple commits within the branch if that's cleaner than picking one type.
14. Update the PRD to set `passes: true` for the completed story, and commit that PRD update on the same story branch (`chore(US-XXX): mark story complete` or folded into the main story commit)
15. Append your progress to `progress.txt`, and commit that update on the same story branch
16. Push the branch (`git push -u origin <branch-name>`) and open a PR against `main` via `gh pr create` — title `<type>(<story-id>): <short summary>` matching the primary commit, body summarizing what was implemented and how it was verified.
17. **Review/fix loop.** Run `/code-review medium <PR number>`. Name the level every time: without one the skill reuses whatever level was typed last in the session. Nits and bugs that predate the change are left out by design, so a clean pass means the change adds no important finding. Then:
    - If it reports findings: fix every one of them on the story branch (or, for a finding you judge to be a false positive, say so explicitly in your report and why), re-run the quality checks, commit, and push.
    - Re-run `/code-review` on the updated diff.
    - Repeat until a review pass returns **zero findings**. There is no round cap — keep looping. If you find yourself oscillating (the same finding reappearing after a fix, or fixes trading one finding for another across three-plus rounds), stop looping and report the deadlock instead of merging.
18. Once a review pass is clean and `npm run check` + `npm run lint` + `showboat verify` all pass on the final commit, merge the PR to `main` (`gh pr merge --squash --delete-branch`), then `git checkout main && git pull`.
19. **Next story or stop** (see Stop Condition): if the human asked for more than one story and stories remain, go back to step 1 for the next one: re-read `prd.json` and `progress.txt` rather than trusting what you remember of them. Otherwise report the merged PR URL and the next story's id, then stop.

    This is the reason steps 10/12/14/15 are not optional busywork: everything the next story needs — patterns, gotchas, why a structure is the way it is — has to be in `CLAUDE.md`, `progress.txt` or the PRD notes **before** the merge, because the agent that picks up the next story cannot see this conversation.

### Tools
- **Showboat** (`uvx showboat`): the proof-of-work log. `uvx showboat --help` is the spec; `exec` captures a command, `image` a screenshot, `pop` removes the last entry, `verify` replays every block.
- **`npm run dev:local` / `npm run dev:deliver` / `npm run dev:run -- <cmd>`**: the local app and its fakes, mail into the local inbox, and any script (verify-*.mts, the seeder, drizzle-kit) against the local database. Nothing in a story's verification touches production.
- **A browser**: Claude's browser tools, Claude in Chrome, or a Playwright script; `rodney` (`rodney --help`, `rodney --local`) if it is installed. Use what the session has; don't install one mid-story without saying so.
- **`/code-review`**: the review in step 17.

## Progress Report Format

APPEND to progress.txt (never replace, always append):
```
## [Date/Time] - [Story ID]
- What was implemented
- Files changed
- **Learnings for future iterations:**
  - Patterns discovered (e.g., "this codebase uses X for Y")
  - Gotchas encountered (e.g., "don't forget to update Z when changing W")
  - Useful context (e.g., "the evaluation panel is in component X")
---
```

The learnings section is critical - it helps future iterations avoid repeating mistakes and understand the codebase better.

## Consolidate Patterns

If you discover a **reusable pattern** that future iterations should know, add it to the `## Codebase Patterns` section at the TOP of progress.txt (create it if it doesn't exist). This section should consolidate the most important learnings:

```
## Codebase Patterns
- Example: Use `sql<number>` template for aggregations
- Example: Always use `IF NOT EXISTS` for migrations
- Example: Export types from actions.ts for UI components
```

Only add patterns that are **general and reusable**, not story-specific details.

## Update CLAUDE.md Files

Before committing, check if any edited files have learnings worth preserving in nearby CLAUDE.md files:

1. **Identify directories with edited files** - Look at which directories you modified
2. **Check for existing CLAUDE.md** - Look for CLAUDE.md in those directories or parent directories
3. **Add valuable learnings** - If you discovered something future developers/agents should know:
   - API patterns or conventions specific to that module
   - Gotchas or non-obvious requirements
   - Dependencies between files
   - Testing approaches for that area
   - Configuration or environment requirements

**Examples of good CLAUDE.md additions:**
- "When modifying X, also update Y to keep them in sync"
- "This module uses pattern Z for all API calls"
- "Tests require the dev server running on PORT 3000"
- "Field names must match the template exactly"

**Do NOT add:**
- Story-specific implementation details
- Temporary debugging notes
- Information already in progress.txt

Only update CLAUDE.md if you have **genuinely reusable knowledge** that would help future work in that directory.

## Quality Requirements

- ALL commits must pass your project's quality checks (typecheck, lint, test)
- Do NOT commit broken code
- Keep changes focused and minimal
- Follow existing code patterns

## Browser Testing

For any story that changes UI, verify it in a real browser against `npm run dev:local`:

1. Sign in with the code printed in the `dev:local` terminal (`-- --reset` clears the login-code rate limit along with all local data)
2. Seed what the story needs (`npm run dev:deliver` for mail; the demo seeder runs on a fresh `.dev/`)
3. Exercise the change, including its empty, error and narrow-screen states
4. Capture screenshots into the demo with `showboat image`

If no browser tool is available, decide it **at step 7**: the story is **Blocked** (see Stop Condition). Still run steps 8-13 and 15-16 (checks, commit, progress entry, push, PR), but **skip step 14**, so `passes` stays `false` on the branch, and skip steps 17-18 (no review loop, no merge). Title the PR `[needs browser check] …` and say in its body what to check by hand. End the run there: step 4 would pick this story again, and later stories may build on it.

## Stop Condition

**Run as many stories as the human asked for**: one by default; "the next 3", "the whole backlog" and so on mean that many, in priority order, each through all of steps 1-18 on its own branch and PR. Stop early on a deadlock or a blocker. After the last one, report every PR URL, what was verified, and which story is next.

Three ways an iteration ends:

- **Merged** (the normal case). Report the PR URL and the next story's id. If every story in `prd.json` now has `passes: true`, say so explicitly.
- **Review deadlock** (see step 17). Leave the PR open, do not merge, and report exactly what's stuck.
- **Blocked** — a missing credential, ambiguous acceptance criteria, or a decision only the human can make. Report the blocker rather than guessing or marking a story `passes: true` it didn't earn.

## Important

- Every story on its own branch, ending in exactly one merged PR; never two stories on one branch
- Never merge a PR whose latest review pass still has open findings
- Never start a story while the previous one's PR is still open: merge it, or stop and report
- Commit frequently within the story's branch
- Keep CI green
- Read the Codebase Patterns section in progress.txt before starting