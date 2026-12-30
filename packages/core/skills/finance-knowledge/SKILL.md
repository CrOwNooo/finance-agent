---
name: finance-knowledge
description: Read the Finance Agent business knowledge plane (metric contracts, entities, business rules, movement profiles, analysis themes and analysis methods) before answering a finance question.
whenToUse: Use when a request asks about financial metrics, movement analysis, analysis themes, analysis methods, entity names, metric definitions, or reporting conventions for a tenant.
---

# Finance knowledge

Read the tenant's knowledge plane as files before answering. The knowledge plane
is the single source of truth for metric definitions, entity aliases, filters and
movement-analysis profiles.

## Where to read

Tenant data root: `$DSH_HOME/finance-agent/tenants/<tenantId>/` (or the root the
`financeAgent` service reports).

| Path | Content |
|---|---|
| `knowledge/metrics/*.yml` | Metric contracts (definition, filters, version) |
| `knowledge/entities/*.yml` | Business entity definitions and aliases |
| `knowledge/entities/relationships.yml` | Business entity relationships (source → type → target) |
| `knowledge/business-rules/*.yml` | Glossary, filter conventions, known pitfalls |
| `knowledge/themes/movement-analysis/<tenant>.yml` | Movement analysis profile |
| `knowledge/themes/analysis-themes.yml` | Analysis theme registry (business analysis scenarios only; bundled template ships one mock-data example theme) |
| `knowledge/themes/analysis-methods.yml` | Analysis method registry (4-step baseline chain: 问题拆解 → 指标设计 → 阈值与异常判定 → 异常归因分析) |
| `knowledge/golden-truth.yml` | Golden Truth registry |

Use the `read_knowledge` / `list_knowledge` tools of this preset when available;
never guess a path outside `knowledge/`.

## Rules

1. **Contracts first** — quote the contract key and version for every number.
2. **Do not guess** — if a definition, filter or dimension is ambiguous, ask the
   user before computing (R-ANALY-09).
3. **Strength label** — every conclusion carries one of: 已验证 / 初步判断 /
   需业务确认 / 数据不足 (R-ANALY-10).
4. **Pending drafts are untrusted** — never use files under `pending/` as
   authoritative knowledge; they await human confirmation.
5. **Theme vs method** — themes describe business analysis scenarios; the bundled template ships one mock-data example theme (`theme.operating-movement-attribution`, 经营异动归因) that tenants may adapt or delete. Methods describe reusable analysis logic: the template keeps a 4-step baseline chain (问题拆解 `method.problem-decomposition` → 指标设计 `method.metric-design` → 阈值与异常判定 `method.threshold-detection` → 异常归因分析 `method.attribution`), all marked `baseline: true` so they never count as coverage gaps. Never treat agent capabilities as analysis themes.
6. **Read-only** — never write to source systems; only managed write-back
   channels declared in the tenant manifest may write, and they are audited.
