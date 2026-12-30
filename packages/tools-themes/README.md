# Finance Agent themes tools

Themes-lane tools mounted by the `finance-themes` preset. Disjoint from the other lane toolsets.

| Tool | Purpose |
|---|---|
| `list_analysis_themes` | List analysis themes (business analysis scenarios only) with status and referenced methods |
| `list_analysis_methods` | List analysis methods (reusable analysis logics) with inputs, steps, outputs, evidence and pitfalls |
| `get_analysis_coverage` | Read catalog coverage: implemented/planned themes, uncovered non-baseline methods, baseline chain, broken references |
| `propose_theme_draft` | Write an `analysis-theme` untrusted draft into `pending/` |
| `propose_method_draft` | Write an `analysis-method` untrusted draft into `pending/` |
| `list_theme_drafts` | List pending theme/method drafts owned by the themes module |
| `run_themes_audit` | Run the themes catalog audit now (snapshot + daily report) |

The bundled template carries a 4-step baseline method chain (problem decomposition → metric design → threshold detection → attribution) and one mock-data example theme; baseline methods are excluded from `coverage.uncovered_methods`.
