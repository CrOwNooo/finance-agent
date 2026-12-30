# Finance Agent

Open-source DSH bundle for finance data and analysis.

## What it installs

- `finance-agent-core` host row: tenant data paths, knowledge-plane reads and
  writes, credential references, read-only gate, managed write-back,
  `finance-knowledge` skill, module runtime, daily scheduler, host entry tools
  (`finance_modules`, `finance_dispatch`, `finance_run_module`), read-only
  movement page and `/finance-agent/api/...` console API.
- `finance-agent-console` client row: sidebar 「财务工作台」 panel with agent
  modules, run logs, knowledge base (entity definitions, relationships, graph
  logs), analysis themes & methods, requirements & RSI and governance board.
- Seven agent presets: `finance-data`, `finance-analyst`, `finance-governance`,
  `finance-knowledge`, `finance-review`, `finance-themes`, `finance-rsi` (each
  with its own disjoint toolset).

## Optional integrations

Not required by this bundle. Install `dsh-plugin-automations`, `dsh-schedule`
or `dsh-im` separately when you want extra unattended scheduling or IM
interaction; the core degrades with structured `service-unavailable` results
when they are absent. The daily module schedule runs in-process.

## Quickstart

See [docs/10-getting-started.md](../../docs/10-getting-started.md); multi-agent
instance design in [docs/22-multi-agent-instance.md](../../docs/22-multi-agent-instance.md).
