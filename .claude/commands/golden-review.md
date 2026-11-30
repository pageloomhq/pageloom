---
description: Review failing golden tests and explain each visual difference
---

1. Run the golden tests (`bun run test` filtered to golden, or the golden script).
2. For each failure, open the diff image and describe what changed in plain words
   (for example "the second line of the Arabic note moved 2 pt up").
3. Say whether the change looks intended (caused by the current task) or a regression.
4. For intended changes, give me the exact `bun run golden:approve <name>` commands but
   do not run them. For regressions, propose a fix.
