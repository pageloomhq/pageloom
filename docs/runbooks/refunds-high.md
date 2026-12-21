# PageloomRefundsHigh

**Meaning:** PDFs were charged after layout and then not finished, so their credits went back.
Customers got an error or a cut-off download.

**Check first**

- `pageloom_refunds_total` by `kind` on the dashboard: one kind (`generate`, `html`, `form`) or all?
- API logs for `generate: refunding failed`, `generate: archiving failed` and signing errors, with
  request IDs.
- Storage and the archive: a full disk or an unreachable bucket fails the archive step
  (`ARCHIVE_FAILED`).
- A release in the last hour: compare with the previous version.

**Fix**

- Release: roll back.
- Storage: free space or restore the bucket's access; the archive needs it before PDFs are sent.
- Timestamp authority down (signed PDFs, `TIMESTAMP_FAILED`): nothing to do on our side; it recovers
  on its own, customers can retry with the same Idempotency-Key.

**Escalate** if refunds stay above 5% for 30 minutes after a rollback.
