# Debugging and operations

Pageloom must be debuggable by its owner. Determinism is the foundation: any job can be replayed exactly.

- **Repro bundles:** template version, engine version and profile, options, flags, resources by hash, payload (encrypted, redacted or omitted), render report and expected output hash; captured automatically for failures, on demand with consent, or downloaded by customers. Commands: `repro`, `repro --engine`, `--template-version`, `--debug <stage>`, `repro:minimize`, `repro:redact`, `repro:fixture`.
- **Observability:** request IDs end to end; structured JSON logs without payloads or secrets; OpenTelemetry traces per stage; metrics for errors, render time, queue, memory, warnings, fetches, billing reconciliation, webhooks; error tracking with releases; alerts linked to runbooks.
- **Engine inspection:** debug options returning stage outputs; layout inspector; pagination trace explaining every break; display list dumps and diffs; text and font report; render report per job.
- **Mitigation:** engine and template pinning and rollback, compatibility profiles, feature flags, canaries, corpus diffs before releases, kill switches.
- **Process:** triage → collect → classify → reproduce → isolate → inspect → fix with regression test → verify → release safely → postmortem.
- **Customers:** exact validation errors, request log with render reports, payload preview and inspector, debug bundle download, version rollback, webhook replay, status page.

Built alongside build-plan items 0.6, 1.11, 1.13, 2.2–2.7, 3.1–3.4, 3.14, 4.2, 4.3, 4.13 and Phase 6. Claude Code: the `debugging-ops` skill and `/debug`, `/postmortem` commands.
