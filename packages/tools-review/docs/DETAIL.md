# Finance Agent review tools · detail

Tools mounted only inside the `finance-review` preset.

- `list_scheduled_runs` reads the instance run ledger (`instance/runs/*.json`) so the review agent can inspect daily scheduled executions of the data, analyst, governance and knowledge modules.
- `run_review_check` executes the daily review job: it checks each enabled module's latest run for today, automatically reruns failed or missing runs once, and records the verdict in `instance/reviews/<date>.json`.
- `list_reviews` reads recorded verdicts for the console governance board and manual inspections.
- Optional integrations are never required by these tools.
