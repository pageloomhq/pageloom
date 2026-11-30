# How to use Claude on Pageloom

A practical playbook. Use **Claude Code** (desktop app or terminal) for anything that touches the repository,
and a **Claude chat** for thinking, design decisions and updating the live design docs.

| Task | Use |
|---|---|
| Writing, running, testing, debugging code | Claude Code in the project folder |
| Deciding how something should work, comparing options | Claude chat |
| Updating the live design doc, roadmap, mockups | Claude chat |
| Quick questions about a library or concept | Either; chat keeps code sessions clean |

---

## Part 1 · First-time setup (once)

1. Follow `docs/setup-ubuntu.md` until Claude Code opens the `pageloom` folder.
2. Send this first message and check the answer:
   ```text
   What do you know about this project, which skills and slash commands can you see, and what is the next
   build item?
   ```
   Expected: it describes Pageloom, lists 12 skills and 8 commands, and names item 0.1.
3. If skills or commands are missing, the hidden `.claude/` folder did not copy; copy the kit again.

---

## Part 2 · The daily rhythm (every build item)

1. **Start fresh:** open a new session (or type `/clear`). `docs/STATUS.md` loads automatically; type `/resume`. One build item per session.
2. **Pick the work:** type `/next-step`. Claude finds the next item in `docs/design/build-plan.md`, loads the
   right skills and design file, and proposes a plan.
3. **Review the plan** before any code. Check:
   - it only touches the packages the item needs,
   - it adds no new dependency (or asks first),
   - the tests match the item's check in the build plan,
   - it says how *you* will verify it.
   Reply with corrections, or "Approved, go ahead."
4. **Let it build.** Approve commands as they come up; safe ones (tests, lint) run without asking.
5. **Check:** type `/check` (lint, typecheck, tests, short summary).
6. **Verify yourself:** for PDF work, open the files in `out/` in Chrome, Document Viewer and Okular; select
   and copy text; look at Hindi and Arabic samples. For editor work, try it in the browser.
7. **Understand it:** ask "Explain what you changed and why, in plain words" for anything you could not
   explain to someone else. You will be the one debugging it later.
8. **Commit and push yourself**, using the message Claude proposes, with the item ID:
   `feat(engine): 1.2 line breaking and justification`.
9. **Hand off and close:** type `/handoff` so `docs/STATUS.md` is ready for next time, commit it, and close the session.

---

## Part 3 · Prompts for common situations

**Start a specific build item**
```text
Use the build-step skill. Build item 2.4 (tables across pages). Read docs/design/pagination.md, the
"Tables across pages" part. Done means: 500-row and 60-column tables paginate correctly in golden tests.
Plan first.
```

**Add a new block type**
```text
/new-block icon
```
Review the README it writes (purpose, props, page-break behaviour) before saying go.

**Something is broken**
```text
/debug req_01JD8X…
```
or describe it: "The total moved to page 3 after yesterday's change. Use the debugging-ops skill." Claude
reproduces first, explains the cause, then proposes a fix with a regression test.

**Something is slow**
```text
/bench layout
```
Then: "Profile the slowest case and propose a fix. Use the performance skill. Don't change the baseline."

**Rich text editor work**
```text
Use the rich-text-editor skill. Build milestone E2 from docs/specs/rich-text-editor.md section 13.
Match the behaviour of docs/prototypes/rich-text-editor-prototype.html. Plan first.
```

**A decision that is hard to reverse**
```text
/adr Use Taffy only for flex and grid, own code for block flow
```

**A failing golden test**
```text
/golden-review
```
Claude explains each visual difference and gives you the approve command; you decide.

**Learn the code**
```text
Explain how packages/engine/src/paginate works: the main steps, the data it uses, and the three most
likely places for bugs. Keep it under a page.
```

**Review before merging**
```text
Review the changes since the last commit against CLAUDE.md and the relevant skills. List problems by
severity; do not change code.
```

---

## Part 4 · When the design changes

1. Discuss the change in a **Claude chat** and update the live design doc there.
2. Ask the chat for the updated topic file, or tell Claude Code:
   ```text
   Update docs/design/<file>.md to match this decision: <one paragraph>. Change only that section.
   ```
3. If a rule changed, update `CLAUDE.md` or the matching skill.
4. Record it: `/adr <title>`.
5. Commit: `docs: <what changed>`.

Never let Claude build a feature that is only in `docs/feature-backlog.md`; move it into the design first.

---

## Part 5 · Keeping sessions cheap and sharp

- One item per session; `/clear` between items; `/compact` if a session must continue.
- Point at exact files: `@packages/engine/src/text/shape.ts`, `docs/design/pagination.md`.
- Keep output short: `/check` and quiet tests; never paste big logs or JSON into the chat.
- Use a smaller model for routine work (tests, docs, renames) and a stronger one for engine design (`/model`).
- If Claude goes in circles: stop, `/clear`, restart the item with what you learned in the prompt.

---

## Part 6 · Safety habits

- You push to GitHub, not Claude (`git push` is blocked on purpose).
- Read every diff before committing; reject plans that add packages or touch unrelated code.
- Never paste real API keys or customer data; use `.env` (ignored) and fake data in `tests/`.
- If Claude seems unsure about a library, ask it to read the package's types in `node_modules` first.

---

## Part 7 · Weekly routine

| When | Do |
|---|---|
| Start of week | `/next-step` to see where you are; skim `docs/design/build-plan.md` for the phase gate |
| After each item | `/check`, verify, commit with the item ID |
| End of week | `/bench`; ask for a review of the week's changes; update design files for any decisions |
| End of a phase | Check every item's done criteria and the phase gate before starting the next phase |

---

## Quick reference

| Command | Use it to |
|---|---|
| `/next-step` | Plan the next build item |
| `/check` | Lint, typecheck, test, summarize |
| `/adr <title>` | Record a decision |
| `/golden-review` | Explain failing visual tests |
| `/new-block <name>` | Add a block plugin |
| `/bench` | Run benchmarks against the baseline |
| `/debug <id>` | Investigate a problem |
| `/postmortem` | Write up an incident |
| `/handoff` | Update docs/STATUS.md at the end of a session |
| `/resume` | Plan the next step from docs/STATUS.md |

| Skill | Loads for |
|---|---|
| build-step | Any build item |
| template-format | Model v2, builder, commands, JSON |
| pdf-engine | Engine, pagination, PDF writer, golden tests |
| data-validation | Rules, patterns, validator |
| math-chem | Formulas and LaTeX |
| images-assets | Images, uploads, fetching |
| html-renderer | Native HTML to PDF, HTML import |
| api-backend | Backend (Phase 3+) |
| debugging-ops | Bugs, incidents, debuggability |
| plugin-authoring | New or changed block types |
| performance | Anything slow or on a hot path |
| rich-text-editor | Typing, cursor, selection, paste, formatting |

## Faster sessions

Use the pageloom-dev MCP tools and subagents described in `docs/dev-acceleration.md`, for example:
"Use design_section for pagination, 'Tables across pages'", "Run the test-runner subagent for
@pageloom/engine", "Ask the reviewer subagent to review my diff".

