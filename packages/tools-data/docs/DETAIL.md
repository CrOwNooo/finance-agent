# Finance Agent data tools · detail

Tools mounted only inside the `finance-data` preset.

- `run_pipeline` executes a deterministic pipeline (extract -> quality gate -> movement cube) and records runs/lineage/gates.
- `get_run_status` and `get_quality_report` expose failure visibility and gate results.
- All writes to knowledge are tenant-local drafts under `pending/` with `trust: untrusted` and a source record; `confirm_knowledge_draft` runs conflict detection before applying to `knowledge/`.
- Optional integrations (`dsh-plugin-automations`, `dsh-schedule`, `dsh-im`) are never required by these tools.
