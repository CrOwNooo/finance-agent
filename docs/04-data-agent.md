# 04 · 数据平面 / Data Agent

## 1. 定位

Data Agent 是一条**独立存在的数据产线**，不是被调用的函数。判据：

- 不依赖分析会话即可运行（可单独部署、单独调度、单独验收）；
- 有独立的失败语义（数据没刷新 ≠ 答不出问题）；
- 主要工作发生在**无人值守**时（每天默默干活），而非用户提问时。

## 2. 三大功能

| 功能 | 输入 | 输出 | 关键点 |
|---|---|---|---|
| ① 抽取 Extract | 数据库 / API / 线下表格 / 线上表格 | 原始数据 | 新增数据源是**接入动作**（配置），不是写脚本 |
| ② 清洗 → Golden Truth | 原始数据 | **被登记**的可信表 | **可跳过**（见 §5） |
| ③ 建指标表 | Golden Truth + 分析侧需求 | 指标表 | **需求驱动**，不预先全建 |

## 3. 三类数据源与责任边界

```
                       数据源
                         │
       ┌─────────────────┼─────────────────┐
       ▼                 ▼                 ▼
  ① 已有数仓        ② 非数仓结构化      ③ 非数仓非结构化
  (客户 DWH)         (API / 线上表格)    (线下表格 / 人工)
       │                 │                 │
       │ 直接读          │ 抽取 → 清洗      │ 抽取 → 清洗
       │ 不重复建仓       │ agent 负责存储    │ agent 负责存储
       ▼                 ▼                 ▼
  ┌──────────────────────────────────────────────┐
  │       Golden Truth 登记册（统一登记）         │
  │  外部责任 (cleaned)  vs  自身责任 (raw→cleaned) │
  └──────────────────────────────────────────────┘
```

| 类型 | 责任方 | 初始 trust | 处理 |
|---|---|---|---|
| 已有数仓 | 客户数仓团队 | `cleaned` | 直接读、登记即用 |
| 非数仓结构化（API / 线上表格） | Data Agent | `raw` | 抽取 → 清洗 → 存储 → 登记 |
| 非数仓非结构化（线下表格 / 人工） | Data Agent | `raw` | 同上（可含人工补录） |

**trust 表达的不只是「干不干净」，而是责任边界**：数仓数据出问题找数仓团队；非数仓数据出问题找 Data Agent。

## 4. Golden Truth

### 4.1 登记册字段

| 字段 | 含义 |
|---|---|
| `truth_id` | 唯一标识（如 `gt.order_master`） |
| `name` | 业务名称 |
| `source` | `{ type, ref, trust, owner }`：来源类型、引用（表名 / 表格 token / 文件）、初始可信度、责任方 |
| `produced_by` | 产出者：管道 id 或上游团队 |
| `trust_level` | `raw` → `cleaned`（经清洗后） |
| `schema` | 列清单与语义 |
| `consumed_by` | 消费方（管道 / 指标契约） |
| `freshness` | `{ last_ok, sla }`：最近成功时间与允许的最大陈旧时长 |

### 4.2 可信度分档

| 档位 | 含义 | 处理 | 例子 |
|---|---|---|---|
| `cleaned` | 上游已清洗，可直接信任 | 跳过清洗，直接登记 | 数仓团队产出的明细表 |
| `raw` | 抽取来的原始数据 | 走清洗管道 | 线上表格、线下表格 |

### 4.3 登记示例

```yaml
truth_id: gt.config_master
name: 业务配置主表
source: { type: lark_bitable, ref: <table_token>, trust: raw, owner: data-agent }
produced_by: pipeline.sales_daily
trust_level: raw -> cleaned
schema: [id, entity_name, site, committed_qty, unit_price, start_month, end_month]
consumed_by: [pipeline.metric_daily, metric.monthly_gap]
freshness: { last_ok: 2026-01-01T11:45, sla: 26h }
```

### 4.4 生命周期

```
registered(raw) ──清洗──► cleaned ──► consumed_by 增加 ──► stale ──refresh──► cleaned
                                │
                                └──► deprecated（不再被消费）
```

**为什么登记册必需**：中间 CSV 若不登记，就（a）每次重拉（b）他处无法复用（c）无法回答「谁产的、可信吗、多久没更新」。

## 5. 清洗是可跳过阶段

清洗规则是声明式的；是否执行由 `trust` 决定：

```yaml
- id: clean
  type: transform
  rules: [normalize_entity_name, drop_cancelled_rows, monthly_to_daily]
  skip_if: source.trust == cleaned        # 上游已清洗 → 跳过
```

## 6. 管道声明式模型

每条管道是一份声明式配置（YAML），五段 + 质量门 + 物化 + 新鲜度：

```yaml
pipeline: sales_daily
schedule: 45 11 * * *
steps:
  - id: extract
    type: lark_bitable                    # 连接器类型：impala / jdbc / http_api / file / lark_bitable
    tables: [master, price, exclude]
    produce: [gt.config_master, gt.config_price, gt.config_exclude]
  - id: clean
    type: transform
    rules: [normalize_entity_name, drop_cancelled_rows, monthly_to_daily]
    skip_if: source.trust == cleaned
  - id: gate
    type: quality_gate
    checks: [completeness, timeliness, variance, consistency]
    on_fail: block                        # block | warn | escalate
  - id: materialize
    type: materialize_table
    metric: monthly_gap                   # 需求驱动
    output: table.metric_gap_daily
    freshness: { sla: 26h, on_stale: refresh, idempotent_key: content_hash }
  - id: publish
    type: publish_lark                    # 受管回写通道（审计留痕）
    target: <dashboard_or_base>
```

**连接器类型是可扩展的集合**：数据库驱动、HTTP API、文件（Excel / CSV）、线上表格（飞书多维表格等）。新增一种来源 = 实现一个连接器 + 写一段配置，不产生新的专用脚本。

## 7. 质量门

| 检查 | 含义 | 阻断 |
|---|---|---|
| completeness | 该来的行 / 分区都在（对比上期基数） | 是 |
| timeliness | 源数据落库时间在阈值内 | 是 |
| variance | 环比波动超阈值（如收入骤降而成本不变 = 未落完） | 是 |
| consistency | 勾稽关系（收入 − 成本 = 毛利；两侧总额对账） | 是 |
| drift | 口径 − SQL 漂移 | 标注（不阻断） |

质量门失败必须输出：哪一项、期望值、实际值、建议动作。**不静默通过。**

## 8. 物化、新鲜度与三层时效

### 8.1 新鲜度契约

```yaml
freshness:
  sla: 26h                          # 超过即视为陈旧
  on_stale: refresh                 # refresh | warn | block
  check_window: 20 8-22/2 * * *     # 巡检频率
  idempotent_key: content_hash      # 幂等判据
```

### 8.2 三层时效（必须分清，否则会设计错）

| 层 | 含义 | 由什么保证 |
|---|---|---|
| 数据时效 | 源数据本身的 T+1 | 上游（受源系统限制） |
| 物化时效 | 指标表多久没刷 | `freshness.sla` + 巡检 |
| 查询时效 | 用户提问到拿到答案 | 热路径读表（秒级） |

**用户只感知第三层**，提升它的办法是把前两层做扎实（预物化 + 及时刷新）。

## 9. 物化判据

```
                     一个分析请求
                          │
              ┌───────────┴───────────┐
              │ 会不会重复消费？        │
              └───────────┬───────────┘
                   否 ────┴──── 是
                   │             │
                   ▼             ▼
            adhoc 直达 SQL   制式分析 → 物化存储
            现算现取         可刷新 / 可复用
```

| 场景 | 路径 | 延迟 |
|---|---|---|
| 一次性的导个数 / 核对 | adhoc 旁路直达 | 秒级 |
| 规则固定的周期性分析 | 契约 → 管道 → 物化 | 读表秒级 |
| 临时探索性分析 | 契约拿口径 + 现算 | 中等 |

## 10. 编排、失败可见、掉线恢复

**两种运行模式并存**：

- **主动**：Golden Truth 按调度无人值守刷新（保新鲜）；
- **被动**：指标表由分析侧需求触发建设（不预先全建）。

**失败处理链**：失败 → ① 自动重试 → ② 仍失败唤起 agent 处置会话（异常兜底）→ ③ 处置不了推告警。

**「今天哪些表没刷新」是一等可查项**（单一查询入口）。

**掉线恢复**：进程中断 / 主机休眠 / 重启后，未完成的任务自动续跑；已完成的不重复产出（依赖幂等键）。

## 11. 血缘与运行登记

每次产出记录：

- 用了哪些 Golden Truth（含其 `truth_id` 与快照时间）
- 经过哪些清洗规则版本
- 过了哪些质量门（通过 / 告警）
- 对应哪个指标契约版本
- 运行 id、耗时、产物路径

## 12. 与其它平面的接口

### 下派请求（A → D，契约化）

```yaml
request_id: req-20260101-001
from: analyst-agent
metric: monthly_gap
period: 2025-12
dimensions: [entity, site]
priority: normal
```

响应状态：`materialized`（可读）/ `running`（排队或执行中）/ `blocked`（质量门失败，附原因）/ `rejected`（无契约或口径未定义，附缺什么）。

### 契约读取（D → B）

管线只引用指标契约的 key 与版本，不内嵌 SQL 文本。

## 13. 端到端示例

```
场景 A：已有数仓（trust=cleaned）
  数仓明细表 ──登记──► Golden Truth(cleaned) ──► 指标表（需求驱动，按契约 SQL 物化）

场景 B：线上表格（trust=raw）
  线上表格 5 张 ──[extract]──► 原始数据 ──[clean]──► Golden Truth(cleaned)
        ──[gate]──► [materialize 指标表] ──[publish 看板]

两个场景共用同一条链路的后半段（质量门 → 指标表 → 发布），
差别只在「有没有清洗」这一步。
```