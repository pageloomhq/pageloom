---
description: Run lint, typecheck and tests, and summarise the result
---

Run, in order, stopping at the first failure:

1. `bun run lint`
2. `bun run check:deps`
3. `bun run typecheck`
4. `bun run test`

Then report in a few lines: what passed, what failed with the key error, and the most likely
fix. If everything passed, list the files changed since the last commit (`git status`) and
propose a Conventional Commit message. Do not commit or push.
