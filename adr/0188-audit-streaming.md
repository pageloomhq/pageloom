# 0188. Audit streaming through webhooks

- Status: accepted
- Date: 2026-12-20

## Context

5.11 asks for audit export, streaming and sealing. Export (`/audit-events/export`), the hash chain
with `verify`, and the daily seal already exist (adr/0139). Security teams also want every event in
their SIEM as it happens. Webhooks already deliver signed, retried events through `safeFetch`.

## Decision

- A new webhook event type, `audit.recorded`, carries each audit event as stored: seq, action,
  actor, target, changes, IP, request ID, time, `prevHash` and `hash`, so the receiver can check the
  chain. It is emitted by `audit()` inside the same transaction as the event.
- It is opt-in: an endpoint for every event type (empty `events`) does not get it; an endpoint must
  name it. Existing endpoints see no change.
- Delivery, signatures, retries and pausing are the webhooks' own (adr/0140).

## Consequences

- One small query per audited change to look for subscribed endpoints.
- Audit events hold no document data or secrets (adr/0139), so the stream does not either; it does
  hold IP addresses, as the export does.
- Not built: pushing sealed day files to a storage bucket, syslog or vendor-specific SIEM formats.
