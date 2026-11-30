# Using Claude Code well on Pageloom

Claude Code works best when it always has the right context, small well-defined tasks, and a
fast way to check its own work. This repo is set up for exactly that.

## 1. How this kit gives Claude context

| Layer | Loaded | Holds |
|---|---|---|
| `CLAUDE.md` | Every session, automatically | Current phase, stack, hard rules, commands |
| `.claude/skills/*` | When a task matches the skill's description | Deep rules for the engine, template format, validation, backend, and the step workflow |
| `.claude/commands/*` | When you type the slash command | Repeatable routines: `/next-step`, `/check`, `/adr`, `/golden-review` |
| `docs/design/*.md` | Only the file a task names | The v2 design, split by topic (index: README.md) |
| `docs/design/build-plan.md`, `docs/steps.md` | Read by `/next-step` | Build items with checks; session prompts |

Keep `CLAUDE.md` short and true. Put detail in skills and the design doc, and point to sections
by name ("read the Rendering engine section") rather than asking Claude to read everything.

## 2. The rhythm for every step

1. **Fresh context.** Start a new session or run `/clear` before each step. Old conversation
   from a different task makes answers worse, not better.
2. **Plan before code.** Every prompt ends with "Plan first". Use plan mode if your version
   has it (toggled with Shift+Tab in recent versions). Read the plan; correct wrong file paths,
   extra packages or scope creep before saying go.
3. **Small diffs.** If a plan touches more than one package or more than ~10 files, ask Claude
   to split it.
4. **Tests are the contract.** For engine work, ask for tests first, then code that passes them.
5. **Verify.** Run `/check`. For visual work, open the PDF yourself; Claude cannot see your screen.
6. **Commit.** One green step, one commit. Git is your undo button.

## 3. Prompts that work

- Name the skill: "Use the pdf-engine skill." It makes the right rules load every time.
- Name the design section and the exact output file: "Write out/font.pdf".
- State the check: "Done means the file opens in Chrome, Acrobat and Preview and text copies correctly."
- Constrain: "No new dependencies", "Only touch packages/pdf".
- When the answer is unclear, ask Claude to explain before changing code: "Explain why the Arabic
  glyphs are reversed, then propose a fix."

## 4. Keeping Claude accurate

- **Library APIs:** if Claude is unsure about harfbuzzjs, re2js, Elysia or Better Auth, ask it
  to read the package's types in `node_modules` or its README before writing code. Don't accept
  guessed method names.
- **Versions:** pinned versions and the two-week rule live in the design doc. Reject any plan
  that bumps a version or adds a package without asking.
- **PDF correctness:** a PDF that opens in one reader can still be broken. Always check three readers.
- **Scripts:** text that looks right to you may be wrong to a native reader. Get Hindi and
  Arabic output reviewed early.

## 5. Permissions and safety

`.claude/settings.json` pre-approves safe commands (install, lint, typecheck, tests, generate,
git status and diff, docker compose) and blocks risky ones (`git push`, `rm -rf`, reading
`.env` files). Push to GitHub yourself after reviewing. Never paste real API keys or customer
data into a session; use `.env` (ignored by git) and fake data in `tests/`.

## 6. When things go wrong

- **Going in circles:** stop, `/clear`, and restart the step with what you learned in the prompt.
- **Big messy diff:** `git restore .` (or `git stash`) and re-plan smaller.
- **Context getting long:** use `/compact` or start fresh; long sessions drift from CLAUDE.md.
- **Repeated mistake:** add a one-line rule to `CLAUDE.md` or the relevant skill so it never
  happens again. This is how the repo gets smarter over time.
- **Design question, not a code question:** come back to the design doc conversation, update the
  doc, update the matching `docs/design/` file, then continue.

## 7. Updating the kit

- Changed a rule? Update the design doc, then `CLAUDE.md`, then the matching skill.
- Finished a phase? Update "Current phase" in `CLAUDE.md`.
- New repeatable routine? Add a command in `.claude/commands/`.
- New area of deep rules (for example the designer in Phase 4)? Add a skill in `.claude/skills/`.

Claude Code documentation: https://code.claude.com/docs/en/overview

## 8. Using fewer tokens

- **Read less:** point prompts at one design file and section (`docs/design/pagination.md`, tables part), never the whole `docs/` folder.
- **Keep CLAUDE.md short:** it loads every session; detail lives in skills and design files.
- **Blocked reads:** `.claude/settings.json` stops Claude reading `node_modules`, `dist`, `out`, coverage, golden snapshots and the lock file.
- **Short output:** quiet test reporters that stop at the first failure; `/check` reports only failures and a summary; write large fixtures to files instead of printing them.
- **Fresh sessions:** one build item per session, `/clear` between items, `/compact` if a session must go on.
- **Plan first:** wrong directions are cheapest to fix before code exists.
- **Exact references:** `@packages/engine/src/text/shape.ts` instead of "find the shaping code".
- **Right model:** a smaller model for routine edits, tests and docs; a stronger one for engine design (`/model`).
- **In chats:** a new chat per topic, a Claude Project holding the design files, and targeted edits instead of full rewrites.

