# Repro bundles

Determinism means the same inputs always produce the same bytes. A repro bundle captures those inputs so any production job can be replayed locally.

## Contents (a zip)

```
bundle/
├── manifest.json        ids, versions, hashes, options
├── template.json        the exact template version used (canonical JSON)
├── data.json            payload: encrypted, or redacted, or omitted (see privacy)
├── resources/           fonts and images actually used, named by sha256
├── render-report.json   warnings from the original run
└── expected.sha256      hash of the PDF production produced (if it produced one)
```

```json
{
  "bundleVersion": 1,
  "requestId": "req_01JD…", "jobId": "job_01JD…", "workspaceId": "org_…",
  "templateId": "tpl_…", "templateVersion": 7,
  "engineVersion": "1.4.2", "compatProfile": "1.3",
  "options": { "generatedAt": "2026-11-26T10:42:07Z", "locale": "de-DE", "timeZone": "Europe/Berlin" },
  "flags": { "newTableSplitter": false },
  "resources": [{ "kind": "font", "sha256": "…", "name": "NotoSans-Regular.ttf" }],
  "data": { "mode": "encrypted" | "redacted" | "omitted", "keyId": "…" },
  "capturedAt": "…", "expiresAt": "…"
}
```

## When bundles are captured

- Automatically for failed jobs and jobs with error-level render warnings (data kept encrypted, short retention, for example 7 days).
- On demand from the admin panel for a reported job, with the customer's consent recorded in the audit log.
- By customers themselves: "Download debug bundle" in their request log, so they can send it.

## Privacy

- Payloads are encrypted with a key held by the platform; decrypting is an audited admin action.
- `repro:redact` replaces string values with same-length placeholders and numbers with same-magnitude values, keeping structure, lengths and script (Latin stays Latin, Arabic stays Arabic) so layout bugs still reproduce.
- Bundles never go into Git; only minimized, redacted fixtures do.

## Commands to implement (in `scripts/`)

| Command | Does |
|---|---|
| `bun run repro <bundle>` | Renders with the recorded engine version and options; prints output hash and compares with `expected.sha256` |
| `bun run repro <bundle> --engine <v>` | Renders with another engine version (bisecting) |
| `bun run repro <bundle> --template-version <n>` | Swap in another template version |
| `bun run repro <bundle> --debug <stage>` | Writes stage outputs: resolved tree, layout boxes, pagination trace, display list |
| `bun run repro:minimize <bundle>` | Delta-debugging: removes data rows, fields and blocks while the failure still occurs; writes a minimal bundle |
| `bun run repro:redact <bundle>` | Produces a redacted copy safe to share or commit as a fixture |
| `bun run repro:fixture <bundle> <name>` | Turns a minimal, redacted bundle into `tests/golden/<name>/` |

A bundle "reproduces" when the output hash matches production; if it does not, suspect engine version, compatibility profile, fonts, flags or options before suspecting the code.
