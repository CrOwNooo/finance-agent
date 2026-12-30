# Finance Agent analysis tools · detail

Tools mounted only inside the `finance-analyst` preset.

- Reads go through the `financeAgent` host service, so path-escape and pending-draft rules stay centralized.
- `run_movement_analysis` runs the deterministic kernel for a tenant (optional anchor/base/scope) and writes result JSON, markdown report and the read-only HTML page.
- Writes are limited to tenant-local `requests/`, `feedback.jsonl` and movement artifacts; no source-system writes.
- When the core host service is unavailable, every tool returns `{ ok: false, reason: 'service-unavailable', service: 'financeAgent' }` instead of throwing.
