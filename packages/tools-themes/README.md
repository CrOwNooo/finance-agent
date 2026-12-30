# Finance Agent themes tools

Themes-lane tools mounted by the `finance-themes` preset. Disjoint from the other lane toolsets.

| Tool | Purpose |
|---|---|
| `list_analysis_themes` | List analysis themes (business analysis scenarios only) with status and referenced methods |
| `list_analysis_methods` | List analysis methods (reusable analysis logics) with inputs, steps, outputs, evidence and pitfalls |
| `get_analysis_coverage` | Read catalog coverage: implemented/planned themes, uncovered methods, broken references |
| `propose_theme_draft` | Write an `analysis-theme` untrusted draft into `pending/` |
| `propose_method_draft` | Write an `analysis-method` untrusted draft into `pending/` |
| `list_theme_drafts` | List pending theme/method drafts owned by the themes module |
| `run_themes_audit` | Run the themes catalog audit now (snapshot + daily report) |
