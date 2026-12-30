# Tenant knowledge skeleton

This directory is copied into a tenant's `knowledge/` on first initialization.
Replace the empty registries below with the tenant's real contracts, entities,
business rules, movement profile, analysis themes and analysis methods.

| Path | Purpose |
|---|---|
| `metrics/` | Metric contracts (B1) |
| `entities/` | Entity graph and aliases (B2) |
| `business-rules/` | Glossary, filter conventions, known pitfalls (B3) |
| `themes/movement-analysis/<tenant>.yml` | Movement analysis profile |
| `themes/analysis-themes.yml` | Analysis theme registry (business scenarios) |
| `themes/analysis-methods.yml` | Analysis method registry (reusable logics) |
| `golden-truth.yml` | Golden Truth registry |
