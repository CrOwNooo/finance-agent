# Finance Agent core

Host-plane plugin for the Finance Agent bundle.

## What it does

- Resolves the tenant data root (`config.tenantRoot` -> `DSH_FINANCE_AGENT_HOME` ->
  `$DSH_HOME/finance-agent` -> `~/.dsh/finance-agent`).
- Provides the `financeAgent` Cordis service:
  - tenant: `initTenant`, `tenantPath`, `tenantLayout`
  - knowledge: `listKnowledge`, `readKnowledge` (pending drafts require `{ allowPending: true }`), `registerContractDraft`, `listDrafts`, `confirmDraft`, `loadEntities`, `loadRelationships`, `matchEntity`
  - security: `resolveCredential`, `redact`, `assertReadOnlySql`, `assertReadOnlyOperation`, `managedWriteBack`
  - data plane: `runPipeline`, `runMovement`, `getRunStatus`, `getRunRecord`, `getLatestRun`, `listGoldenTruth`
  - governance: `recordFeedback`, `listFeedback`, `triageFeedback`, `classifyFeedback`, `createTicket`, `updateTicketState`
  - analysis catalog: `listAnalysisThemes`, `listAnalysisMethods`, `loadAnalysisCatalog`, `runThemesAudit`, `listThemeReports`, `getThemeSnapshot`
  - RSI: `summarizeRsi`, `getRsiSummary`, `listRsiRequirements`, `listRsiProposals`, `listRsiReports`
  - observability: `recordCostEvent`, `getCostSummary`, `health`
- Registers the bundled `finance-knowledge` skill from the package's own
  `skills/` directory (resolved with `import.meta.url`).
- Registers a read-only route `/finance-agent/<tenant>/<theme>` when the DSH
  `webServer` service is available (returns the latest movement `index.html`).

## Modules (`lib/`)

| File | Role |
|---|---|
| `index.js` | Cordis plugin entry (`apply`), service wiring, skill provider, read-only route |
| `paths.js` / `tenant.js` | Tenant path resolution, escape checks, first-run init |
| `credentials.js` / `readonly.js` | Credential refs, redaction, read-only dual gate, managed write-back |
| `knowledge.js` / `knowledge-write.js` / `entities.js` | Knowledge reads, pending drafts + conflict detection, entity matching |
| `yaml.js` / `csv.js` / `store.js` | Zero-dependency YAML/CSV parsers and SQLite store (node:sqlite) |
| `connectors.js` | Connector SPI: `file.csv`, `sql.sqlite` (read-only), `http.json` |
| `pipeline.js` / `gate.js` | Deterministic pipeline executor and 5 quality gates |
| `movement.js` / `movement-run.js` / `render.js` | Movement analysis kernel, tenant runner, report + read-only HTML |
| `feedback.js` / `observability.js` | Feedback state machine, cost events (unpriced marked), JSON logger |
| `analysis-themes.js` | Analysis theme/method catalog loader (baseline method chain, coverage gaps) and daily themes audit (snapshot + report) |
| `rsi.js` | Session/requirement capture, daily RSI usage summary, self-reinforcement proposals |

## Configuration

| Field | Default | Meaning |
|---|---|---|
| `tenantRoot` | `$DSH_HOME/finance-agent` | Root directory holding all tenant data |
| `knowledgeReadOnly` | `true` | Reserved; knowledge writes always go through `pending/` |
| `logLevel` | `info` | Structured JSON log level |

## Security

See [docs/12-security.md](../../docs/12-security.md): read-only dual gate,
credential references (`env:` / `cred:`), path-escape rejection, audit boundary.
