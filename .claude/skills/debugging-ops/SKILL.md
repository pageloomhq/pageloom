---
name: debugging-ops
description: Any bug, incident, request or job ID, wrong PDF, slow job, or debuggability feature (repro bundles, traces, logs, rollback).
---

# Debugging and operations

Pageloom must be debuggable by its owner, not just by luck. Two jobs:

- **A. Investigate** a problem (incident, bug report, failed job, wrong output).
- **B. Build** the debuggability features as the product is developed.

Design summary: `docs/design/debugging.md`. Detailed references (read only the one you need):

| Reference | Read when |
|---|---|
| `references/repro-bundle.md` | Capturing, reproducing, minimizing or redacting a failing job |
| `references/observability.md` | Logs, request IDs, traces, metrics, error tracking, alerts |
| `references/engine-inspection.md` | Layout inspector, pagination trace, display list dumps, text and font reports, debug options |
| `references/runbooks.md` | Responding to a specific alert or symptom |
| `references/rollback-and-releases.md` | Rolling back engine or template versions, flags, canaries, kill switches |
| `references/postmortem-template.md` | Writing up an incident |
| `references/customer-debugging.md` | What customers can see and do themselves |

## Non-negotiable rules

- **Mitigate before you fix** when customers are affected: roll back the engine version or template version, or switch off a flag, then debug calmly (`rollback-and-releases.md`).
- **Reproduce before you change code.** No fix without a failing reproduction; determinism makes this possible.
- **Privacy first:** never copy customer payloads out of production except through a repro bundle with consent or redaction; never paste payloads, keys or image bytes into logs, chat or commits.
- **Every fix ships with a regression test** built from the minimized repro bundle (usually a golden test).
- **Explain the root cause** in plain words before proposing a fix, and make sure the user understands it.
- **Keep production read-only during investigation;** no manual database edits without an audit event and the user's approval.

## A. Investigation workflow

Follow these steps in order and report briefly after each.

1. **Triage:** what is affected (one workspace, one template, everyone), since when, how severe. If many customers are affected, go to mitigation first.
2. **Collect:** ask for the request ID or job ID; gather the error, render report, template version, engine version and recent deploys or engine releases (`observability.md`).
3. **Classify** the problem:
   - Input: payload invalid or unexpected → check validation errors and data schema.
   - Template: a published change caused it → compare template versions and their regression diffs.
   - Engine: layout, text, pagination or PDF output wrong → engine inspection.
   - Platform: queue, workers, storage, fetch, auth, billing → logs, traces, metrics, runbooks.
4. **Reproduce:** capture or request the repro bundle and run `bun run repro <bundle>`; confirm the same output hash as production (`repro-bundle.md`). If it does not reproduce, check engine version, fonts, resources and flags first.
5. **Isolate:**
   - Bisect engine versions with `bun run repro <bundle> --engine <version>`.
   - Bisect template versions the same way.
   - Minimize the bundle (`bun run repro:minimize`) to the smallest data and template that still fail.
   - Find the stage: resolve, layout, paginate, display list or writer (stage outputs with `--debug`).
6. **Inspect** with the engine tools: layout inspector, pagination trace, display list diff, text and font report (`engine-inspection.md`).
7. **Fix:** write the failing test from the minimized bundle first, then the fix; respect all CLAUDE.md rules; if layout changes for existing templates, it needs a compatibility profile.
8. **Verify:** the repro now passes; the golden suite and the template corpus diff show no unintended changes; deterministic output holds.
9. **Release safely:** canary or flag, watch metrics, then full rollout (`rollback-and-releases.md`).
10. **Write it up:** a short postmortem for incidents (`postmortem-template.md`) and an ADR if a design decision changed.

## B. Building debuggability

Implement these as the related build-plan items are built; each is part of the definition of done.

| Capability | Build with | Reference |
|---|---|---|
| Deterministic output and output hashes | 0.6, 1.11 | `repro-bundle.md` |
| Render report saved per job | 1.13, 3.3 | `engine-inspection.md` |
| Debug options in the engine (stage outputs, traces) | 1.13, 2.2 | `engine-inspection.md` |
| Pagination trace | 2.2 to 2.7 | `engine-inspection.md` |
| Request IDs, structured logs, tracing, metrics, error tracking | 3.1 to 3.4 | `observability.md` |
| Repro bundle capture, `repro`, `repro:minimize`, `repro:redact` | 3.3 | `repro-bundle.md` |
| Engine and template version pinning, rollback, flags | 1.11, 3.2 | `rollback-and-releases.md` |
| Alerts and runbooks | 3.14, 6 | `runbooks.md` |
| Layout inspector and admin job view | 4.3, 4.13 | `engine-inspection.md` |
| Customer-facing request log and render reports | 4.2 | `customer-debugging.md` |

When building any feature, ask: if this fails in production at 2 a.m., what will the owner need to see, and can they reproduce it? Add the log fields, trace span, render-report warning and test fixture before calling it done.

## Talking to the user

Explain causes and fixes in plain language with the evidence (log line, trace stage, diff image). Give the exact commands to run. Never claim a fix works until the reproduction passes.
