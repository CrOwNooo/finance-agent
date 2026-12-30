# Finance Agent data tools

Data-lane tools mounted by the `finance-data` preset. Disjoint from the
analysis-lane toolset (`@finance-agent/tools-analyst`).

| Tool | Purpose |
|---|---|
| `list_golden_truth` | Read the Golden Truth registry |
| `get_run_status` | List recorded runs and the latest succeeded run per pipeline |
| `get_quality_report` | Read the latest succeeded run's quality gate checks |
| `run_pipeline` | Run a deterministic pipeline (extract -> gates -> cube) |
| `register_contract` | Write a contract draft into `pending/` (untrusted, needs confirmation) |
| `list_knowledge_drafts` | List pending knowledge drafts |
| `confirm_knowledge_draft` | Confirm or reject a draft (conflicts reported, never overwritten) |
