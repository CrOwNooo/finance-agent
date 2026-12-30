# 22 · 多 Agent 实例与财务工作台

> 目标：一个 Finance Agent 实例 = 一个租户数据根（默认 `$DSH_HOME/finance-agent`），内含一组可独立开关的 Agent 模块；
> 用户只对统一入口说话，由入口分派给各子 Agent；每个子 Agent 也能以独立 DSH 会话使用；
> 治理、知识整理与主题目录审计由每日定时任务自动执行；侧边栏「财务工作台」汇总状态、工作日志、知识库、分析主题与治理看板。

## 1. 七个 Agent 模块

| 模块 id | preset | 职责 | 默认每日时间（Asia/Shanghai） | 工具包 |
|---|---|---|---|---|
| `data` | `finance-data` | 管道、质量门、血缘、Golden Truth 登记 | 06:00 | `@finance-agent/tools-data` |
| `analyst` | `finance-analyst` | 读契约、取数、移动分析与报告 | 06:30 | `@finance-agent/tools-analyst` |
| `governance` | `finance-governance` | 治理看板刷新、反馈归类、工单、治理审计 | 07:00 | `@finance-agent/tools-governance` |
| `knowledge` | `finance-knowledge` | 维护业务实体与关系图谱：实体/关系草稿冲突检查、知识图谱整理日志 | 07:30 | `@finance-agent/tools-knowledge` |
| `review` | `finance-review` | 复核当日调度执行情况，异常自动补跑 | 08:00 | `@finance-agent/tools-review` |
| `themes` | `finance-themes` | 维护分析主题与分析方法目录：引用校验、覆盖缺口、每日目录审计 | 08:15 | `@finance-agent/tools-themes` |
| `rsi` | `finance-rsi` | 自我强化：记录用户需求与会话，每日总结各 Agent 的 Skill/工具使用，输出自我强化建议 | 08:30 | `@finance-agent/tools-rsi` |

- 七个预设均在 `packages/bundle/cordis.patch.yml` 中声明，persona 只有这一份来源；每个预设只挂载对应泳道的工具包（互斥）。
- 七个模块共享同一知识平面与租户数据，但工具能力隔离：分析 Agent 拿不到管道/登记工具，数据 Agent 拿不到分析工具，依此类推。
- 知识写入仍遵守 [17-knowledge-write.md](17-knowledge-write.md)：任何 Agent 只能写 `pending/` 未信任草稿，人工确认后才进入 `knowledge/`。

## 2. 实例注册表与开关

实例配置位于 `<tenantRoot>/instance/agents.yml`（首次访问自动生成默认值）：

```yaml
schema_version: 1
timezone: Asia/Shanghai
default_tenant: acme
agents:
  - id: data
    preset: finance-data
    name: 数据 Agent
    description: ...
    enabled: true
    schedule:
      enabled: true
      time: "06:00"
  - id: analyst
    ...
```

- `enabled: false` 立即对该实例生效（无需重启 profile）：调度器跳过该模块、统一入口拒绝分派、面板对应页面显示停用、写操作被拒绝。
- 语义边界：
  - **knowledge 关闭**：停止每日知识图谱整理与实体/关系草稿确认；`finance-analyst` 等读取 `knowledge/` 照常可用；历史实体、关系、整理日志保留可看；主题/方法草稿归 `themes` 模块，不受影响。
  - **themes 关闭**：停止目录审计、手动运行、入口分派与主题/方法草稿确认；目录仍为只读共享，`rsi` 与 `analyst` 可继续读取；历史快照与报告保留可看。
  - **governance 关闭**：停止治理审计与看板刷新；面板治理页显示已关闭并展示最近快照（若有）。
  - 其余模块关闭：停止对应调度、手动运行与入口分派。
- 调度时间 `time` 为实例时区下的 `HH:MM`，按天执行；同一模块同一时间槽每天最多触发一次（`instance/scheduler-state.json` 去重）。

## 3. 统一入口与独立使用

- **统一入口**：沿用 `standard` preset。`@finance-agent/core` 以 host 级工具注册（对所有会话可见）：
  - `finance_modules`：查看模块状态/开关/调度/最近运行。
  - `finance_dispatch`：把财务任务分派给指定模块的 subagent（`ctx.subagents.startActivation` 指定 `agentPreset`）；模块停用时拒绝。
  - `finance_run_module`：立即运行某模块的确定性任务。
- **独立使用**：面板每个模块卡片有「打开会话」，通过 `uiWorkspace.startSession(undefined, { agentPreset })` 打开一个普通 DSH 会话（preset 会话，不是面板内嵌聊天）。
- `finance-knowledge` skill 仍由 core 的 skill provider 提供，分析/知识/复核泳道按需挂载 `dsh-tool-skill`。

## 4. 每日任务与工作日志

每个模块的运行都记为一条运行记录：`instance/runs/<run_id>.json`，字段：

```json
{
  "run_id": "arun-...",
  "module": "knowledge",
  "trigger": "schedule | manual | entry-tool | tool | review-rerun",
  "actor": "scheduler | console | standard-entry | finance-review | ...",
  "status": "running | succeeded | failed | skipped",
  "started_at": "...",
  "finished_at": "...",
  "input": { "tenant": "acme", "force": false },
  "summary": { "tenants": [ ... ] },
  "outputs": ["instance/reports/knowledge/acme-2026-12-29.md"],
  "error": null
}
```

确定性任务：

| 模块 | 行为 | 产物 |
|---|---|---|
| `data` | 按租户 raw 文件推断管道模板并执行 `runPipeline`（默认幂等；`force` 可强制） | 指标表/运行记录 |
| `analyst` | 执行 `runMovementForTenant` | `artifacts/movement/<tenant>/<anchor>/{result.json,report.md,index.html}` |
| `governance` | 汇总质量门、移动分析、反馈/工单、草稿、成本、审计 | `instance/governance/<tenant>.json` |
| `knowledge` | 读取业务实体定义、实体关系记录、待确认实体/关系草稿与反馈，校验引用与冲突并生成知识图谱整理日志 | `instance/reports/knowledge/<tenant>-<date>.md` |
| `review` | 检查当日 data/analyst/governance/knowledge 是否成功运行；失败或缺失时**自动补跑一次**并记录结论 | `instance/reviews/<date>.json` |
| `themes` | 按租户校验分析主题/方法目录的引用完整性，计算覆盖缺口并输出目录审计 | `instance/themes/<tenant>.json`、`instance/reports/themes/<tenant>-<date>.md` |
| `rsi` | 汇总当日捕获的用户需求、会话与各 Agent 的 Skill/工具使用，对照分析主题/方法目录找缺口 | `instance/rsi/summary/<date>.json`、`instance/rsi/proposals/<date>.json`、`instance/reports/rsi/<date>.md` |

- 知识整理只读内部输入（前期以实例内部数据为主，后续可扩展外部输入源）；永不直接改写 `knowledge/`。
- 复核只针对每日调度任务的执行情况，不替代业务判断；补跑失败会在复核结论中标记 `unresolved`。
- 并发保护：同一实例同一模块同时只允许一个运行（运行中再次触发返回 `module-running`）。
- `rsi` 为实例级汇总（不按租户拆分），与 `review` 同样在 `runModuleNow` 中单独处理；`review` 的必查清单仍为 data/analyst/governance/knowledge 四项，`themes` 08:15 与 RSI 08:30 独立执行。

### 4.1 RSI：需求记录、会话与自我强化

RSI（recursive self-improvement）由 `packages/core/lib/rsi.js` 实现，只记录元数据与脱敏文本，永不改写知识库或业务数据：

- **需求记录**：监听 `session/event` 的 `user/message`（仅 `source.kind === 'user'`），写入 `instance/rsi/requirements/<date>.jsonl`（按实例时区归日，脱敏、截断）。
- **会话记录**：监听 `session/created`、`session/event`（`tool/call`、`tool/result`、`turn/start`、`turn/end`）与 `session/disposed`，按会话写入 `instance/rsi/sessions/<session>.jsonl`，记录 preset、调用的 skill、`finance_dispatch` 目标模块、工具名与失败标记。
- **每日总结**：`rsi` 模块按模块/预设聚合会话数、需求数、Skill 调用、工具调用、分派目标、失败数；用主题 `keywords` 匹配需求文本得到主题命中与缺口；生成建议类型：`theme-gap`（规划中主题被请求）、`repeated-request`（重复需求）、`method-gap`（方法未被任何主题引用）、`catalog-broken-ref`（目录断链）、`agent-idle`（模块闲置）、`tool-failures`（工具失败）。
- **建议只落建议**：`instance/rsi/proposals/<date>.json` 与报告；不自动创建知识草稿或改配置，人工确认后再走 [17-knowledge-write.md](17-knowledge-write.md) 的草稿协议。

### 4.2 分析主题与分析方法（独立模块 `themes`）

分析主题与方法目录作为独立可开关的第七个模块 `themes`（preset `finance-themes`，每日 08:15）维护；详细设计见 [23-analysis-themes-module.md](23-analysis-themes-module.md)。

| 项 | 说明 |
|---|---|
| 模块 | `themes` / `finance-themes` / `@finance-agent/tools-themes`，每日 08:15 |
| 目录文件 | 仍在知识平面 `knowledge/themes/analysis-themes.yml`、`knowledge/themes/analysis-methods.yml`，对所有 Agent 只读共享 |
| 维护职责 | 主题/方法登记、引用完整性校验、覆盖缺口、每日目录审计（`instance/themes/<tenant>.json`、`instance/reports/themes/<tenant>-<date>.md`） |
| 草稿 | `analysis-theme` / `analysis-method` 草稿由 `themes` 模块确认（`/api/themes/drafts/...`）；`knowledge` 模块不再接受这两类草稿 |
| 默认目录 | 仓库模板含 1 个 mock 数据示例主题 `theme.operating-movement-attribution`（经营异动归因，implemented）与 4 步基线方法链（问题拆解 → 指标设计 → 阈值与异常判定 → 异常归因分析，均标 `baseline: true`）；基线方法不计入覆盖缺口，其余主题与方法由租户经 `themes` 模块草稿登记或直接改写模板 |
| 边界 | 主题只放业务分析场景；Agent 能力项（编排、主题注册、报告生成、看板、知识库/记忆、可观测等）不进入主题清单 |
| 与 `rsi` 关系 | `rsi` 只读目录，按需求关键词命中与目录缺口产出 `theme-gap` / `method-gap` / `catalog-broken-ref` 建议 |
| 工具 | `list_analysis_themes`、`list_analysis_methods`、`get_analysis_coverage`、`propose_theme_draft`、`propose_method_draft`、`list_theme_drafts`、`run_themes_audit` |

## 5. 控制台 API 与侧边栏面板

`@finance-agent/core` 在 host webserver 上提供 `/finance-agent/api/...`（本机同源鉴权；无外部写系统）：

| 方法与路径 | 作用 |
|---|---|
| `GET /finance-agent/api/overview?tenant=` | 模块列表（含开关、调度、最近运行、运行中）、租户列表、默认租户 |
| `POST /finance-agent/api/modules/<id>/toggle` | `{ enabled: boolean }` 切换模块 |
| `POST /finance-agent/api/modules/<id>/run` | `{ tenant?, force? }` 立即运行模块 |
| `GET /finance-agent/api/runs?module=&limit=` | 工作日志（实例运行记录） |
| `GET /finance-agent/api/knowledge?tenant=` | 业务实体定义、业务实体关系、待确认实体/关系草稿、知识图谱整理日志、模块开关；不含分析主题/方法、知识文件列表、Golden Truth |
| `POST /finance-agent/api/knowledge/drafts/<draftId>/confirm` | `{ tenant, decision: confirm\|reject }` 确认/拒绝 knowledge 模块草稿（工作台只展示 `entity` / `entity-relationship`；knowledge 停用时 409；主题/方法类返回 400 `wrong-draft-kind`） |
| `GET /finance-agent/api/themes?tenant=` | 分析主题、分析方法、覆盖缺口、待确认主题/方法草稿、最近目录快照、每日目录报告、模块开关 |
| `POST /finance-agent/api/themes/drafts/<draftId>/confirm` | `{ tenant, decision: confirm\|reject }` 确认/拒绝主题/方法草稿（themes 停用时 409；非主题类返回 400 `wrong-draft-kind`） |
| `GET /finance-agent/api/governance?tenant=` | 治理看板快照（质量门/移动分析/反馈工单/草稿/成本/审计/最近复核） |
| `GET /finance-agent/api/reviews?limit=` | 每日复核结论列表 |
| `GET /finance-agent/api/rsi?tenant=&limit=` | 当日用户需求记录、RSI 汇总（各 Agent 使用）、自我强化建议、每日 RSI 报告、模块开关 |

`@finance-agent/console` 是 client 插件（`packages/console/lib/client.js`），通过 `sidebar.panellist` 注册「财务工作台」侧边栏入口，并在 `main` 槽注册整页面板；沿用 DSH 设计 token（`--dsw-alias-*`，自动适配明暗主题），顶部为实例信息、租户切换与 KPI 概览条，下方六个页签：

1. **Agent 模块**：七个模块卡片，显示开关、每日调度、运行状态、最近运行；可切换开关、立即运行、打开对应 preset 的普通会话。
2. **工作日志**：按模块筛选的运行记录流水（状态、触发方式、耗时/时间、摘要、错误、产出）。
3. **知识库**：只保留三块业务内容——**业务实体定义**（按类型分组的实体、别名、属性，附待确认实体草稿与确认/拒绝）、**业务实体关系**（source → type → target、属性与证据，附待确认关系草稿与确认/拒绝）、**知识图谱整理日志**（每日图谱整理日志与统计）；不展示知识文件列表、Golden Truth、分析主题/分析方法。knowledge 停用时显示停用横幅并禁用写入按钮。
4. **分析主题**：分析主题（状态、场景、引用方法、缺失方法）、分析方法（intent、被主题引用情况）、待确认主题/方法草稿（确认/拒绝）、覆盖缺口、最近目录快照与每日目录报告；themes 停用时显示停用横幅并禁用写入按钮。
5. **需求与 RSI**：用户需求记录（时间/会话/preset/轮次/文本）、各 Agent 功能使用（会话、需求、skills、tools、分派、失败）、自我强化建议（类型/优先级/原因/建议/证据）、每日 RSI 报告；rsi 停用时显示停用横幅。
6. **治理看板**：质量门、最新移动分析、反馈与工单、待确认草稿、成本可见性（未配价显式标注）、最近审计、每日复核；governance 停用时显示停用横幅与最近快照。

只读移动分析页 `GET /finance-agent/<tenant>/movement` 继续保留。

## 6. 验收

- `node tests/instance.mjs`：实例注册表（7 个模块）、确定性任务、复核自动补跑、调度槽去重与开关、停用语义、控制台 API、分析主题/方法目录与 `themes` 模块审计/草稿确认、业务实体/关系图谱与知识图谱整理日志、RSI 捕获/汇总/建议。
- `npm run verify`：仓库检查 + 全部测试 + 脱敏扫描 0 命中。
- `tools/check_repo.py` 额外检查：七个 preset 声明与工具包挂载、工具名跨泳道互斥、console 包的 `dsh.client` 与 `./client` 导出。
