# Finance Agent core · detail

Core host services shipped with `@finance-agent/bundle`.

## Capabilities

- Tenant data layout initialization (`tenants/<id>/{manifest.yml,knowledge/,store.sqlite,runs/,artifacts/,pending/}`).
- Knowledge plane read access (`knowledge/` authoritative, `pending/` untrusted drafts), draft confirmation with conflict detection and history snapshots.
- Entity graph: business entity definitions (`knowledge/entities/*.yml`), entity relationships (`knowledge/entities/relationships.yml`, `source → type → target`), entity matching (exact / normalized / alias / ambiguous / unresolved).
- Credential references: `env:VAR` and `cred:NAME`; values never enter logs or tool output.
- Read-only gate: SQL/operation policy plus connector-level read-only connections.
- Managed write-back: only whitelisted channels, audit required (fail-closed).
- Deterministic pipeline executor (`extract`, `transform`, `quality_gate`, `movement_cube`, `publish`) with idempotent keys, retries, run records and lineage.
- Connectors: `file.csv`, `sql.sqlite` (read-only), `http.json` (pagination, timeout, error classes).
- Quality gates: completeness, timeliness, variance, consistency, drift with cold-start handling.
- Movement analysis kernel: anchor selection, 7 sign-only labels, bands/verdicts, two effects, volume-price identity, three-layer GM decomposition with zero-revenue adjustment, closure checks, scope re-run.
- Report rendering: markdown report + minimal read-only HTML page; read-only route when `webServer` is present.
- Feedback state machine, tickets, cost events (unpriced explicitly marked), structured JSON logs, health.
- Analysis theme/method catalog under `knowledge/themes/` with coverage gaps, draft kinds `analysis-theme` / `analysis-method`, and the standalone themes module audit (snapshot + daily report under `instance/themes/` and `instance/reports/themes/`). The bundled template ships one mock-data example theme (`theme.operating-movement-attribution`) and a 4-step baseline method chain (问题拆解 → 指标设计 → 阈值与异常判定 → 异常归因分析), with baseline methods excluded from `uncovered_methods`.
- RSI capture (session events, user requirements, skill/tool usage) and daily summary + self-reinforcement proposals under `instance/rsi/` and `instance/reports/rsi/`.

## Limitations

- Scheduled refresh and IM card delivery depend on optional external plugins
  (`dsh-plugin-automations`, `dsh-schedule`, `dsh-im`); when absent, callers get a
  structured `service-unavailable` result.
- Audit session and nightly knowledge organizer are specified (docs/18) but not yet
  implemented as scheduled sessions.
