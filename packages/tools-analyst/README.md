# Finance Agent analysis tools

Analysis-lane tools mounted by the `finance-analyst` preset. Disjoint from the
data-lane toolset (`@finance-agent/tools-data`) so each preset only sees its own
tools.

| Tool | Purpose |
|---|---|
| `list_knowledge` | List knowledge files for a tenant |
| `read_knowledge` | Read one knowledge file (path-escape guarded) |
| `get_metric_contract` | Read the tenant metric contracts |
| `dispatch_metric_request` | Write a metric request into `requests/` |
| `run_movement_analysis` | Run the deterministic movement kernel and produce result/report/read-only page |
| `record_feedback` | Append a feedback item to `feedback.jsonl` |
