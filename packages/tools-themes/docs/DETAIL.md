# Finance Agent themes tools · detail

Tools mounted only inside the `finance-themes` preset. The catalog files stay in
the knowledge plane (`knowledge/themes/analysis-themes.yml` and
`analysis-methods.yml`) and are read by every agent; this lane owns their
maintenance: reference validation, coverage gaps, draft proposals and the daily
catalog audit.

- `list_analysis_themes` / `list_analysis_methods` / `get_analysis_coverage` read the merged tenant/template catalog and report `implemented`, `planned`, `uncovered_methods` (baseline excluded), `baseline_methods`, `method_chain` and `broken_refs`.
- `propose_theme_draft` / `propose_method_draft` write only untrusted drafts into `pending/`; confirmation happens via the themes console/API and merges into the catalog YAML files.
- `list_theme_drafts` returns only `analysis-theme` / `analysis-method` drafts; knowledge-lane drafts are owned by the knowledge module.
- `run_themes_audit` triggers the `themes` module job and writes `instance/themes/<tenant>.json` plus `instance/reports/themes/<tenant>-<date>.md`.
- Analysis themes are business analysis scenarios only; agent capabilities are never themes. The bundled template ships one mock-data example theme (`theme.operating-movement-attribution`) and a 4-step baseline method chain (`method.problem-decomposition` → `method.metric-design` → `method.threshold-detection` → `method.attribution`); method entries may carry `stage` and `baseline: true`.
