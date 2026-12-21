# Incident response

1. **Acknowledge** the page within 15 minutes and say in the incident channel that you have it.
2. **Decide the severity.** Sev 1: generation down or wrong PDFs for many customers, data exposed.
   Sev 2: one feature down (jobs, webhooks, the studio) or slow for many. Sev 3: one customer.
3. **Post on the status page** for Sev 1 and 2 within 30 minutes (`ops/status/incidents/`, see
   [the status page](../../ops/status/README.md)): what customers see, not the cause. Update at least
   every hour, and when it is fixed.
4. **Stop the harm first.** Roll back the last release, pause a queue, or scale up before you look
   for the cause. Published template versions keep their engine profile, so a rollback never changes
   a customer's documents.
5. **Keep a timeline** in the incident channel: times in UTC, what was seen and done.
6. **After:** write a postmortem with `/postmortem` within five working days for Sev 1 and 2. No
   blame; every action gets an owner.

Personal data exposed? Tell the person on call for security at once: the DPA promises customers
notice within 48 hours.
