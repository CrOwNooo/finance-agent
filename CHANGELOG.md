# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Standalone `themes` agent module (7th module): `@finance-agent/tools-themes`, `preset-finance-themes` (order 26), daily 08:15 catalog audit writing `instance/themes/<tenant>.json` and `instance/reports/themes/<tenant>-<date>.md`; `GET /finance-agent/api/themes` and `POST /finance-agent/api/themes/drafts/<draftId>/confirm`; console tab 「分析主题 / Analysis themes」.
- Business entity graph knowledge base: entity definitions (`knowledge/entities/*.yml`), relationship records (`knowledge/entities/relationships.yml`, `source → type → target`), `entity-relationship` draft kind with orphan-reference checks, `entity-relationship.schema.json`, `list_entities` / `list_entity_relationships` tools, and daily knowledge graph logs.
- Console 「知识库 / Knowledge Base」 tab narrowed to entity definitions, entity relationships and knowledge graph logs; themes/methods moved to their own tab; all new labels localized in Chinese and English.
- `analysis-themes.schema.json` and `analysis-methods.schema.json`; theme/method draft confirmation routed by module (`wrong-draft-kind` across modules; `module-disabled` when `themes` is off).
- Bundled theme/method templates now ship a 4-step baseline method chain (问题拆解 → 指标设计 → 阈值与异常判定 → 异常归因分析, with `stage` and `baseline: true`) and one mock-data example theme (`theme.operating-movement-attribution`, 经营异动归因); baseline methods are excluded from `coverage.uncovered_methods` and reported via `coverage.baseline_methods` / `coverage.method_chain`.
- Zero-dependency implementations under `@finance-agent/core`: YAML/CSV parsers,
  `node:sqlite` tenant store, connector SPI (`file.csv`, `sql.sqlite`, `http.json`),
  deterministic pipeline executor, 5 quality gates, movement analysis kernel,
  markdown/HTML report rendering, knowledge write protocol with conflict detection,
  entity matching, feedback state machine, cost visibility and JSON logs.
- CLI tools: `init-tenant`, `import-mock`, `run-pipeline`, `run-movement`,
  `render-report`, `clean`, and one-command `bootstrap-tenant` (`--demo acme|retail|all`).
- Tests: governance, connector contract, core plugin smoke, end-to-end with golden
  outputs (`mock-data/golden/*.movement.json`), and performance smoke (`tests/perf.mjs`).
- Schema negative checks in `tools/validate.py`.
- Open-source DSH bundle skeleton: `@finance-agent/bundle`, `@finance-agent/core`,
  `@finance-agent/tools-analyst`, `@finance-agent/tools-data`.
- `cordis.patch.yml` with host row and `finance-analyst` / `finance-data` presets.
- Package resource resolution via `import.meta.url` and tenant data layout under
  `$DSH_HOME/finance-agent`.
- Security specification: read-only dual gate, credential references, prompt
  injection boundary, PII/audit redaction, path-escape rejection, managed
  write-back audit boundary.
- Quickstart (`docs/10-getting-started.md`), packaging guide (`docs/11-packaging.md`)
  and machine-readable schemas with a zero-dependency validator.
- ADRs closing open questions: pipeline engine, contract/theme relationship,
  entity storage, storage format.
- Synthetic mock data fully rewritten to fictional fields and categories;
  residual scan (`tools/scan_leaks.py`).
- MIT license and community files (CONTRIBUTING, SECURITY, this changelog).

### Changed

- Design docs updated for a standalone `themes` agent module (analysis themes & methods) and a narrowed knowledge base UI scope (business entity definitions, entity relationships, graph organizing logs): new `docs/23-analysis-themes-module.md`, plus `docs/03/05/13/14/17/19/22` and README cross-references.
- README rewritten with Quickstart first, support matrix, roadmap and FAQ.
- `docs/09-movement-analysis.md` examples and abstraction table desensitized.
- `docs/02-requirements.md` adds R-PKG / R-SEC / R-OPS / R-I18N and performance targets.

## [0.1.0] - 2026-12-28

- Initial open-source skeleton baseline (design documents + package skeleton).
