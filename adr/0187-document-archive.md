# 0187. Document archive with retention

- Status: accepted
- Date: 2026-12-20

## Context

5.10 asks for an archive: banks and regulated industries must keep what they sent, find it again and
delete it when its retention ends. Generated PDFs are streamed and not stored (job outputs expire
after `pdfExpiryDays`). Payloads are never stored or logged.

## Decision

- Off by default. Owners and admins set `archiveDays` (1 to 3,650, null = off) in the workspace
  settings (migration 0024, audited with the other settings).
- With it on, every live PDF is kept: direct generate, HTML render, public form PDFs and job outputs
  (the PDF or ZIP). Test-key and test-link PDFs are never kept. Direct PDFs are held whole and
  archived before the response is sent, so a sent PDF is always archived; if archiving fails the
  caller gets 500 `ARCHIVE_FAILED` and the credits go back. Jobs archive before they are marked
  done (a failure retries the job).
- `archived_document` (FORCE RLS) records template ID and name, version, source and source ID (the
  credit source or job ID, so an idempotent retry is kept once), the caller's `pdf.archiveReference`,
  file name, type, size, pages and SHA-256. The file is in storage (folder `archive`). The data the
  PDF was made from is not kept.
- `/v1/workspaces/:w/archive`: list (newest first; template, reference, date filters; UUIDv7
  cursor), `/:id/file` (download, audited as `archive.downloaded`, `x-pageloom-sha256` header),
  `DELETE /:id` (owners and admins, audited). Reading needs `audit.read` (owners and admins) or an
  API key with the `audit` scope.
- A daily `archive-sweep` cron (worker) deletes documents past `expiresAt` with their files.
- Studio: an Archive page (retention choice, find by reference, download, delete).

## Consequences

- Archiving doubles storage for job outputs and holds direct PDFs in memory before sending them
  (as signing does). Plan limits or pricing for archive storage are not decided; every plan has it.
- Changing `archiveDays` applies to new documents only. Legal holds, WORM storage and full-text
  search are not built.
