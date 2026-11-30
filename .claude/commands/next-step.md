---
description: Find the next unfinished build item and plan it
---

1. Run `git log --oneline -30` and read `docs/design/build-plan.md` (headings and tables only).
2. Identify the first item ID not yet done; say which and why the earlier ones look complete.
3. Use the build-step skill: load the skills the item needs, read only the design file sections it names
   (prompts in `docs/steps.md` for Phase 0), and present a plan: files, tests, how I will verify it.
4. Stop and wait for approval before writing code.

Extra instructions from me, if any: $ARGUMENTS
