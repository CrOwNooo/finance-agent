# Finance Agent bundle · detail

Finance Agent turns external finance data into a trusted Golden Truth and metric
tables, maintained by a deterministic data lane, queried by an analysis agent,
audited by a governance agent, gathered into a business entity graph by a
knowledge agent, catalogued by a themes agent, checked by a review agent and
continuously improved by an RSI agent — all sharing one file-based business
knowledge plane.

## Included rows

| Row id | Package | Role |
|---|---|---|
| `finance-agent-core` | `@finance-agent/core` | Host services, module runtime, scheduler, entry tools, API, bundled knowledge skill |
| `finance-agent-console` | `@finance-agent/console` | Sidebar 「财务工作台」 panel (agents / logs / knowledge / themes / RSI / governance) |
| `preset-finance-analyst` | `@deepseek-ai/dsh-agent-preset` | Analysis lane preset `finance-analyst` |
| `preset-finance-data` | `@deepseek-ai/dsh-agent-preset` | Data lane preset `finance-data` |
| `preset-finance-governance` | `@deepseek-ai/dsh-agent-preset` | Governance lane preset `finance-governance` |
| `preset-finance-knowledge` | `@deepseek-ai/dsh-agent-preset` | Knowledge-graph preset `finance-knowledge` (entity definitions, relationships, graph logs) |
| `preset-finance-review` | `@deepseek-ai/dsh-agent-preset` | Daily execution review preset `finance-review` |
| `preset-finance-themes` | `@deepseek-ai/dsh-agent-preset` | Analysis themes & methods preset `finance-themes` (catalog maintenance, coverage gaps, daily audit) |
| `preset-finance-rsi` | `@deepseek-ai/dsh-agent-preset` | RSI preset `finance-rsi` (requirements/sessions usage summary and self-reinforcement proposals) |

## Requirements

- DSH `>= 0.2.0`
- Node.js `>= 22.5` (built-in `node:sqlite` for the default store)

## Current status

Implemented: host services, security gates, knowledge reads/writes, connector
SPI (`file.csv`, `sql.sqlite`, `http.json`), deterministic pipeline executor,
quality gates, movement-analysis kernel, report + read-only page, feedback state
machine, cost visibility, seven agent presets with disjoint toolsets, toggleable
module registry, daily scheduler, run ledger, governance board snapshots,
knowledge graph logs (entity definitions, entity relationships),
analysis theme/method catalog audit (standalone themes module), review auto-rerun,
RSI requirement/session capture and daily self-reinforcement summary, console
API and sidebar workbench, plus
one-command tenant bootstrap (`packages/core/tools/bootstrap-tenant.mjs`).
Optional external integrations are never required.
