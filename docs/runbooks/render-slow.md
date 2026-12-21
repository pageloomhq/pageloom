# PageloomRenderSlow

**Meaning:** laying out and writing PDFs takes long. Requests may hit timeouts and jobs queue up.

**Check first**

- Is it one `kind`? Jobs use the worker; `generate`, `html` and `form` run in the api.
- CPU and memory of the api and worker pods; `TemenosMemoryHigh` or restarts at the same time.
- Picture and font fetches: slow remote hosts show as slow renders (the fetcher waits up to its
  timeout).
- One workspace sending very large documents: the admin job view shows pages per job.

**Fix**

- Scale the api or the worker out; each instance renders its own requests.
- If one template is the cause, look at it with the pagination trace (`pagination_trace`) and the
  render report, and tell the customer what makes it slow.
- After a release: compare with `bun run bench` on both versions and roll back if the engine got
  slower.
