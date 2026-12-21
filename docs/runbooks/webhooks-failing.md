# PageloomWebhooksFailing

**Meaning:** many webhook deliveries are not answered with a 2xx. Each endpoint retries for 3 days
and pauses itself after its last try.

**Check first**

- Is it many endpoints or one? One failing endpoint is the customer's; it pauses on its own and the
  owner is told.
- Many at once: our outgoing network (proxy, DNS, egress IPs blocked), or the SSRF-safe fetcher
  refusing addresses after a change. Error codes are in `webhook_delivery.last_error`.

**Fix**

- Network: restore egress; deliveries retry on their own, and customers can replay from the studio.
- Fetcher change: roll back.
