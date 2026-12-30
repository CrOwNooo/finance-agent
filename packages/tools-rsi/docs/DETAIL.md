# Finance Agent RSI tools · detail

Tools mounted only inside the `finance-rsi` preset. They read the instance-level
RSI capture under `instance/rsi/` and the daily reports under
`instance/reports/rsi/`; they never rewrite the knowledge plane or business data.

- `list_user_requirements` reads `instance/rsi/requirements/<date>.jsonl` (user-authored messages only, redacted).
- `list_rsi_sessions` reads `instance/rsi/sessions/*.jsonl` to show which sessions ran for each agent preset.
- `get_agent_usage_summary` reads `instance/rsi/summary/<date>.json` (or computes it) to report each agent module's skill calls, tool calls, dispatches and errors.
- `list_rsi_proposals` reads `instance/rsi/proposals/<date>.json`: theme gaps, repeated requests, catalog gaps, idle agents and tool failures.
- `run_rsi_summary` triggers the `rsi` module job and writes summary, proposals and the markdown report.
