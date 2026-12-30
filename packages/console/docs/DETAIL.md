# Finance Agent console · detail

Client plugin for the DSH Web UI registered by `@finance-agent/bundle`. Uses DSH
design tokens (`--dsw-alias-*`) so it follows the host light/dark theme; layout is
a header with tenant switcher and KPI strip, pill tab bar, and card/panel content.

- Adds a sidebar panel entry (`sidebar.panellist` id `finance-agent-console`) labelled 「财务工作台」 and a matching main panel registration. Labels follow the active DSH locale (Chinese and English).
- Tab **Agents**: cards for the seven instance modules (data / analyst / governance / knowledge / review / themes / rsi) with enabled toggle, daily schedule time, running state, last run result, manual run and an 「打开会话」 button that opens an ordinary DSH session with that preset.
- Tab **Work logs**: instance run ledger (`instance/runs/*.json`) with module filter, status, trigger, duration, summary and outputs.
- Tab **Knowledge**: only the business entity graph — business entity definitions (grouped by type with aliases and attributes), business entity relationships (`source → type → target` with attributes and evidence), pending entity/relationship drafts (confirm/reject) and knowledge graph logs (`instance/reports/knowledge/<tenant>-<date>.md`). Analysis themes/methods, knowledge file lists and Golden Truth are not shown here. When the knowledge module is disabled the tab shows a closed banner and disables actions.
- Tab **Themes**: analysis themes, analysis methods (with referencing themes), pending theme/method drafts (confirm/reject), coverage gaps, latest catalog snapshot and daily catalog reports. When the themes module is disabled the tab shows a closed banner and disables actions.
- Tab **Requirements & RSI**: captured user requirements, per-agent skill/tool usage summary, self-reinforcement proposals and daily RSI reports. When the rsi module is disabled the tab shows a closed banner.
- Tab **Governance**: quality gates, latest movement summary, feedback/ticket counts, pending drafts, cost visibility (unpriced marked), recent audit events and latest daily review verdict. When the governance module is disabled the tab shows a closed banner.
- All data is read/written through `/finance-agent/api/...` served by `@finance-agent/core`; no source system is ever written.
