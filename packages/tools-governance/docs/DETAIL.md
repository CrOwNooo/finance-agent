# Finance Agent governance tools · detail

Tools mounted only inside the `finance-governance` preset.

- `get_governance_board` aggregates quality gates, the latest movement summary, feedback and tickets counts, pending knowledge drafts, cost visibility, recent audit events and the latest review verdict.
- `refresh_governance_board` runs the governance module job and persists a fresh snapshot under `instance/governance/<tenant>.json`.
- `triage_feedback` and `create_ticket` operate the feedback/ticket state machine defined in docs/18-governance-state.md.
- Optional integrations are never required by these tools.
