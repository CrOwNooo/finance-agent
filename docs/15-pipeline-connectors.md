# 15 · 连接器 SPI 与管道执行语义

> 对应 P1 缺口：连接器统一接口与首批支持矩阵；DAG、并发、重试、超时/取消、回填、时区、幂等键、部分失败、产物版本与 GC。

## 1. 连接器 SPI

每个连接器实现统一接口（零依赖，ESM）：

```ts
interface Connector {
  /** 连接器类型 id，如 file.csv / sql.sqlite / http.json */
  readonly type: string
  /** 校验连接配置（只读、不含凭据值） */
  validate(config: ConnectorConfig): ValidationResult
  /** 建立只读连接；必须通过只读双闸（docs/12 §1） */
  connect(config: ConnectorConfig, ctx: ConnectorContext): Promise<ReadConnection>
}

interface ReadConnection {
  /** 探测表/文件/schema 清单 */
  listResources(): Promise<ResourceInfo[]>
  /** 读取：分页/增量游标由实现负责；返回 AsyncIterable 或分块数组 */
  read(request: ReadRequest): AsyncIterable<RowBatch>
  /** 取消进行中的读取 */
  cancel(): Promise<void>
  close(): Promise<void>
}

interface ConnectorConfig {
  type: string
  /** 引用形式：env:VAR / cred:NAME；不出现明文 */
  auth?: { kind: 'none' | 'bearer' | 'basic' | 'api-key' | 'dsn'; ref?: string; header?: string }
  endpoint?: string
  options?: Record<string, unknown>
  /** 本地文件连接器只允许这些根目录内 */
  allowedRoots?: string[]
  /** 限流：请求/秒与并发上限 */
  rateLimit?: { rps?: number; burst?: number; maxConcurrent?: number }
  timeoutMs?: number
}

interface ReadRequest {
  resource: string                 // 表名 / 文件路径 / 端点
  columns?: string[]
  /** 增量游标：上次成功的 watermark（由连接器解释） */
  cursor?: { field: string; after: unknown }
  /** 期间上下界（必填于期间查询，防脏日期） */
  bounds?: { field: string; from: string; to: string }
  limit?: number
  signal?: AbortSignal
}
```

### 1.1 接口行为要求

| 关注点 | 要求 |
|---|---|
| 认证 | 只接受 `env:` / `cred:` 引用；连接器不持久化明文；不把凭据写日志 |
| 分页 | `read()` 内部处理分页；对外按批（默认 1000 行）产出 |
| 增量游标 | 连接器声明 `cursorFields`；读取完成后返回 `nextCursor`；管道持久化到 `runs`/`state` 表 |
| 限流 | 令牌桶（`rps`/`burst`）；超限等待而非失败；并发受 `maxConcurrent` 限制 |
| 超时/取消 | 每个请求受 `timeoutMs` 与 `AbortSignal` 控制；取消后释放连接并记录 `cancelled` |
| 类型映射 | 统一映射到 `string / integer / number / boolean / date / timestamp / json`；未知类型报 `type-mapping-error` |
| 错误分类 | `auth-error` / `network-error` / `rate-limited` / `not-found` / `schema-mismatch` / `timeout` / `cancelled` / `connector-error`；只有 `network-error`、`rate-limited`、`timeout` 可重试 |

### 1.2 首批支持矩阵（v0.1）

| 连接器 | 类型 id | 说明 | 状态 |
|---|---|---|---|
| 本地文件 CSV | `file.csv` | 支持表头、分隔符、编码、`allowedRoots` 限制、期间上下界过滤 | 首批 |
| 本地文件 Excel | `file.xlsx` | 单/多 sheet，首行表头 | 首批（可选，依赖 xlsx 解析时标记 optional） |
| SQLite SQL | `sql.sqlite` | 只读连接（`readOnly: true`）+ 只读语句闸；参数化查询 | 首批 |
| 通用 HTTP JSON | `http.json` | GET/分页（page/offset/cursor 三种模式）/Bearer 或 Header 认证/限流/超时 | 首批 |
| 数仓（Impala/Trino/JDBC） | `sql.warehouse` | 留扩展点（驱动由部署方提供，不在核心包内） | 扩展 |
| 线上表格（飞书多维表格等） | `table.lark` | 留扩展点（由 IM/表格插件适配器实现） | 扩展 |

**首版范围**：文件（CSV/Excel）+ SQLite 方言 + 通用 HTTP；其余通过 SPI 扩展，不修改内核。

### 1.3 连接器契约测试

每个连接器必须通过 `connector-contract` 测试套件（见 [20-testing.md](20-testing.md)）：
- 只读闸拒绝写语句（闸 1）与只读连接拒绝写（闸 2）；
- 分页/游标正确；取消后无泄漏；错误分类正确；凭据不落日志。

## 2. 管道声明模型

见 `packages/core/schemas/pipeline.schema.json`。步骤类型：

| type | 输入 | 输出 | 说明 |
|---|---|---|---|
| `extract` | 连接器配置 | `gt.*` 原始表 | 抽取到 `store.sqlite` 的 `gt_<truth_id>`（raw） |
| `transform` | 上游表 | 新 `gt.*` 表 | 清洗规则声明式；`skip_if: source.trust == cleaned` 可跳过 |
| `quality_gate` | 上游表/物化结果 | 门结果 | 见 [16-quality-gates.md](16-quality-gates.md) |
| `materialize_table` | Golden Truth + 指标契约 | `metric_*` 表 | 需求驱动物化；`freshness` 声明 |
| `movement_cube` | Golden Truth + movement profile | `cube_*` 表 | 按 `segments.paths` 逐路径物化 |
| `publish` | 产物 | 外部目标 | 受管回写通道（白名单 + 审计，见 12 §1.2） |

## 3. 执行语义

### 3.1 DAG 与依赖

- 步骤 `depends_on` 必须引用本管道内已存在的步骤 id；未知依赖 → 加载即报 `pipeline-invalid`。
- 执行前拓扑排序；检测到环 → `pipeline-cycle`。
- 同一管道内独立分支可并行（受 `concurrency` 限制，默认 1，最大 16）。
- 队列：每租户串行调度管道（单写者），管道内按并发上限并行；运行状态写 `runs`/`run_steps`。

### 3.2 重试与退避

```yaml
retry: { max_attempts: 3, backoff_ms: 1000, backoff_factor: 2 }
```

- 仅可重试错误（`network-error` / `rate-limited` / `timeout`）触发重试；`auth-error` / `schema-mismatch` / `read-only-violation` 不重试。
- 第 n 次重试等待 `backoff_ms × backoff_factor^(n-1)`，上限 5 分钟；`attempt` 写 `run_steps`。
- 超过 `max_attempts` → 步骤 `failed`，按失败处理链（重试 → 唤起处置会话 → 告警，见 04 §10）。

### 3.3 超时与取消

- 管道级 `timeout_ms` 与步骤级超时（默认取管道值）；超时触发 `AbortSignal`，步骤置 `failed`（`timeout`）。
- 取消：`cancelRun(runId)` → 当前步骤中止、后续步骤置 `cancelled`、运行登记写 `cancelled`；已完成的步骤产物保留（幂等可复用）。

### 3.4 回填（backfill）与增量

| 模式 | 语义 |
|---|---|
| 增量 | 读取 `cursor`（上次成功的 watermark），只抽取游标之后的数据；成功后更新 watermark |
| 回填 | 显式 `backfill: { from, to }` 区间按期间切片逐片执行；每片独立幂等键，可断点续跑 |
| 全量刷新 | 无游标时按 `period` 覆盖写入（先写临时表再原子切换） |

### 3.5 时区与账期窗口

- 管道声明 `timezone`（IANA，默认 `Asia/Shanghai`）；`schedule` 的 cron 按该时区解释。
- 期间字段（`period_field`）查询**必须带上下界**：`from <= period_field < to`；缺省上界 → 校验失败。
- 月/季度账期边界由 profile 的 `source.period_grain` 与 `timezone` 计算；展示统一按租户 `locale`。
- 完整月锚点判定按 09 §3.1 的 `scan_months` 与 `rev_ratio_min`。

### 3.6 幂等键

```
content_hash = sha256(
  canonical_json({
    tenant, pipeline, step_id,
    inputs: [ { truth_id, content_hash_or_watermark } ],
    config_hash: sha256(canonical_json(step.config)),
    period: [from, to] | null
  })
)
```

- 默认 `idempotent_key: content_hash`（按步骤内容与输入快照）。
- `period_key`：`sha256(tenant|pipeline|period)`，回填切片使用。
- `run_id`：仅用于显式强制重跑。
- 已成功的 `(pipeline, step_id, idempotent_key)` 再次出现 → 跳过并复用产物（记录 `skipped_idempotent`），不重复产出（R-DATA-17）。

### 3.7 部分失败与事务边界

- 步骤产物先写临时表/临时文件（`_tmp_<run_id>_<step>`），校验通过后在一个事务内 `DROP/ALTER ... RENAME` 原子切换。
- 步骤失败只回滚本步骤事务；已成功步骤产物保留，重跑从失败步骤开始。
- 质量门 `block` → 本次运行 `blocked`，不切换产物（保持上一次成功版本），不发布。
- 一个运行中多个分支：一个分支失败是否取消其他分支由 `on_fail` 决定（默认取消未开始步骤，已开始步骤允许完成或取消）。

### 3.8 产物版本与 GC

- 产物路径：`artifacts/<pipeline>/<run_id>/`；数据库表带 `_run_id`、`_contract_version`。
- 版本保留：默认最近 30 个成功运行；被看板/报告引用的版本（`references` 表）固定保留。
- GC：`gcArtifacts({ keep: 30, dryRun })`；先审计再删除；不删除 `store.sqlite` 中被引用的表行。
