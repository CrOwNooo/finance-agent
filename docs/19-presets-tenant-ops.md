# 19 · Preset 声明、多租户、成本与可观测性

> 对应 P1 缺口：preset 声明、host ctx key 边界、只读页形态、多租户与凭据、成本与可观测性。
> 七个 Agent 模块（data / analyst / governance / knowledge / review / themes / rsi）与侧边栏「财务工作台」见 [22-multi-agent-instance.md](22-multi-agent-instance.md)；分析主题与方法模块见 [23-analysis-themes-module.md](23-analysis-themes-module.md)。

## 1. Preset 声明

声明在 `packages/bundle/cordis.patch.yml`，由 `@deepseek-ai/dsh-agent-preset` 承载：

| 项 | `finance-analyst`（A） | `finance-data`（D） | `finance-governance`（G） | `finance-knowledge`（K） | `finance-review`（R） | `finance-themes`（T） | `finance-rsi`（S） |
|---|---|---|---|---|---|---|---|
| 声明 id | `finance-analyst` | `finance-data` | `finance-governance` | `finance-knowledge` | `finance-review` | `finance-themes` | `finance-rsi` |
| 顺序 | 20 | 21 | 22 | 23 | 24 | 26 | 25 |
| persona 单一来源 | bundle patch 内的 `@deepseek-ai/dsh-persona` `prefix`；仓库不存第二份副本（07 §4 原则 A） | 同左 | 同左 | 同左 | 同左 | 同左 | 同左 |
| 工具白名单 | `@finance-agent/tools-analyst` + `dsh-tool-skill` + `dsh-tool-ask-user` | `@finance-agent/tools-data` | `@finance-agent/tools-governance` | `@finance-agent/tools-knowledge` + `dsh-tool-skill` | `@finance-agent/tools-review` | `@finance-agent/tools-themes` | `@finance-agent/tools-rsi` |
| skills 挂载 | `finance-knowledge` 由 host 级 `financeAgent` skill provider 提供（core 插件用 `import.meta.url` 解析 `skills/`），preset 挂 `dsh-tool-skill` 使其可被调用 | 同左（数据泳道可读知识，但不含分析工具） | 不挂 skill | 同左（只读知识 + 草稿工具） | 不挂 skill | 不挂 skill（读取目录与主题草稿） | 不挂 skill（读取 RSI 汇总） |
| 模型 / 压缩 | 模型路由走 DSH profile 默认（不写死）；压缩挂 `dsh-compaction-basic` + `dsh-command-compact` | 同左 | 同左 | 同左 | 同左 | 同左 | 同左 |
| 隔离 | 不声明隔离服务；工具只在本 preset 可见 | 同左 | 同左 | 同左 | 同左 | 同左 | 同左 |

**工具集互斥验收**：`tools-analyst`、`tools-data`、`tools-governance`、`tools-knowledge`、`tools-review`、`tools-themes`、`tools-rsi` 的注册名集合必须两两无交集（见 `tools/check_repo.py` 的检查）。

## 2. Host 服务与 ctx key 边界

| key | 提供方 | 类型 | 谁可访问 |
|---|---|---|---|
| `financeAgent` | `@finance-agent/core` | 服务对象（tenantPath / knowledge / credentials / readonly / audit） | 所有 preset 插件（只读或受控写） |
| `skills` | DSH host | skill registry | core 注册 provider；preset 用 `dsh-tool-skill` 调用 |
| `tools` | DSH host | tool registry | tools 插件注册工具 |
| 可选：`automations` / `schedule` / `im` 服务 | 外部插件 | — | 仅 `ctx.get()` 探测，缺失降级；不写进 `inject` |

边界规则：

- 宿主服务（L1）只放共享状态与能力（路径、凭据、只读闸、审计、知识读写）；
- 工具（L2）只放各泳道能力，不直接访问文件系统或凭据，统一经 `financeAgent` 服务；
- preset 插件不提供 host 服务（避免服务隔离问题）。

## 3. 主题只读页与工作台

**只读页**：host 插件注册静态只读路由（`@deepseek-ai/dsh-host-webserver` 可用时）：

- 路由：`GET /finance-agent/<tenant>/<theme>` 返回极简只读 HTML（服务端渲染，无交互、无登录）；
- 数据来自 `artifacts/` 的只读报告 JSON；只读、无写接口；
- 同前缀下 `/finance-agent/api/...` 提供控制台 API（见 [22-multi-agent-instance.md](22-multi-agent-instance.md) §5）。

**工作台**：`@finance-agent/console` client 插件在侧边栏注册「财务工作台」入口与整页面板（Agent 模块 / 工作日志 / 知识库 / 分析主题 / 需求与 RSI / 治理看板六页签），数据全部来自 `/finance-agent/api/...`；不引入对 source 系统的写接口。

## 4. 多租户与凭据

| 项 | 规则 |
|---|---|
| 租户 id | `^[a-z0-9][a-z0-9-]{0,62}$`（见 `paths.js`） |
| 数据隔离 | 每个租户独立目录 `tenants/<tenantId>/`；所有服务接受 `tenantId`；禁止跨租户路径（`assertInside` 拒绝） |
| 凭据占位符 | `env:VAR_NAME` / `cred:NAME`（见 12 §2）；YAML 中写引用，不写值 |
| 单租户 / 多租户 | 同一套代码；单租户 = `tenants/` 下只有一个租户目录（或 `tenantRoot` 指向单租户目录）；无单租户分支代码（R-TENANT-05） |
| 多租户共享 | 知识平面、存储、产物均按租户隔离；不共享可写状态 |
| 跨租户查询 | 默认禁止；管理工具需显式 `--all-tenants` 且只读聚合 |

## 5. 成本与可观测性

### 5.1 成本可见

- `cost_events` 记录每次 LLM 调用（tokens in/out、model、route）与计算耗时。
- **未配价显式标注**：没有价格表的模型/资源，`price_status='unpriced'`、`amount=null`，界面/报告显式显示「未配价」，不得显示 0 或静默估算。
- 预算：租户 `manifest.yml` 可配 `budget: { monthly_amount, currency, on_exceed: warn | block }`；超限告警或阻断 LLM 调用（确定性管道不受影响）。
- 查询入口：`get_cost_summary(tenant, period)` 返回按模型/管道/日期聚合。

### 5.2 日志与运行状态

| 项 | 规则 |
|---|---|
| 日志格式 | 结构化 JSON 单行：`{ ts, level, tenant, component, event, run_id?, message, detail? }`；`detail` 经 `redact()` |
| 级别 | `debug / info / warn / error`；默认 `info`；`debug` 仅显式开启 |
| 运行状态查询 | 单一入口 `get_run_status(tenant)`（工具）+ `runs/` JSON 镜像；回答「今天哪些表没刷新」= `stale` 列表 |
| 健康检查 | `health()` 返回 `{ ok, tenantRoot, store: { ok, schema_version }, knowledge: { ok }, optional: { automations, schedule, im } }` |
| 告警通道 | 见 16 §5.2；IM 缺失降级为 log |

### 5.3 备份 / 恢复 / 卸载

见 [13-storage.md](13-storage.md) §6：备份不含凭据；恢复校验 `schema_version` 并审计；卸载不删租户数据，显式 `clean.mjs --tenant <id> --confirm` 才删除并写审计。

### 5.4 性能目标（验收）

| 场景 | 目标 |
|---|---|
| 热路径查询（已物化指标表） | 秒级（p95 ≤ 2s，不含 LLM） |
| 单条管道（1650 行 mock 数据） | 全链路 ≤ 10s（本地 SQLite） |
| 移动分析内核（单租户 1650 行） | ≤ 2s |
| 工具调用开销（知识读取） | ≤ 100ms |
