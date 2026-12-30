# 05 · 知识平面（B）

## 1. 定位

知识平面**独立于分析平面与数据平面**，它类似**记忆机制**：

- 持续累积、可被唤起、可版本化；
- **可能由不同的 agent 更新它**；
- **所有 agent 共享**同一份业务知识。

它回答一个问题：Agent 怎样才能正确理解这家公司的业务与自己收到的需求。

## 2. 承载什么

| 部件 | 内容 | 例子 |
|---|---|---|
| B1 指标契约 | 定义、公式、SQL（唯一权威）、维度、血缘、版本、owner | 综合毛利率 |
| B2 实体图谱 | 客户 / 产品 / 供应商 / 网点 / 协议 + 关系 + 别名归一 | 同一客户的多个主体名 |
| B3 业务规则库 | 术语表、筛选纪律、判定标准、已知坑 | 哪些行不得计入收入 |
| B4 影响面分析 | 改一处口径 → 受影响主题 / 表 / 看板 | 反查 `used_by` |

### 2.1 指标契约示例

```yaml
key: gross_margin
name: 综合毛利率
version: 3
owner: <owner>
definition: (收入 - 成本) / 收入
dimensions: [month, entity, product, site]
source:
  truths: [gt.settle_detail]
  filters: [<收入侧正常行条件>]
sql: |
  select ...
depends_on: [net_revenue, net_cost]
used_by: [theme.revenue_analysis, dashboard.monthly]   # 由反查得出，不手写
```

### 2.2 实体图谱示例

```yaml
entities:
  - id: customer.acme
    type: 客户
    canonical: Acme
    aliases: [Acme Inc., ACME 中国, Acme-主体A]
    attrs: { region: 国际, tier: 战略 }
  - id: site.starport-t2
    type: 网点
    canonical: 星港枢纽 T2 候机厅
    parent: airport.hkg
```

实体之间的关系单独记录在 `knowledge/entities/relationships.yml`，每条关系是有向的 `source → type → target`：

```yaml
relationships:
  - id: rel.customer.acme.uses.site.starport-t2
    source: customer.acme
    type: 使用
    target: site.starport-t2
    attrs: { since: "2024-01" }
```

### 2.3 业务规则示例

```yaml
rules:
  - id: revenue-filter
    kind: 筛选纪律
    applies_to: [metric.net_revenue, metric.gross_margin]
    rule: 收入口径只计正常行，排除取消与冲销行
  - id: pitfall-entity-alias
    kind: 已知坑
    rule: 同一客户在不同月份可能出现多个主体名，跨月对比必须先归一
    mitigation: 使用 entities 的 aliases
```

## 3. 读写分离（关键设计）

必须把两个动词拆开，它们的正确实现完全不同：

| | 读（共享） | 写（更新） |
|---|---|---|
| 性质 | 同步、被动、廉价 | 异步、主动、需要判断 |
| 实现 | 所有 agent **直接读文件**（经 skill 分发） | **异步整理者**，不阻塞任何 agent |
| 是否需要 agent | 否 | 是 |

> **不需要一个 agent 来「掌管」知识，但需要一个 agent 来「整理」知识。**

### 3.1 为什么读侧不能是 agent

- **延迟与成本**：每次读都要一次 LLM 调用；
- **不确定**：同一问题两次问可能拿到不同知识（对财务口径是灾难）；
- **不可 diff**：知识变化无法 review。

所以读侧必须是**文件资产**：可 git、可 diff、可 review、零延迟、确定。

### 3.2 为什么写侧必须是异步 agent

写入涉及判断，判断需要 LLM：

| 判断 | 例子 |
|---|---|
| 这是知识吗 | 一条稳定的口径规则是；一次寒暄不是 |
| 与已有知识冲突吗 | 新规则说含税、旧规则说不含税 → 必须提审 |
| 该合并吗 | 同一事实两种说法 → 合并 |
| 属于哪一类 | 术语 / 别名 / 判定标准 / 已知坑 |

并且**必须异步**：整理不能阻塞正在回答用户的 agent。

## 4. 文件结构

```
knowledge/
├── glossary.yml                     # 术语表
├── entities/
│   ├── customers.yml                # 客户（含别名）
│   ├── sites.yml                    # 网点 / 站点
│   ├── products.yml                 # 产品
│   ├── suppliers.yml                # 供应商
│   ├── agreements.yml               # 协议
│   └── relationships.yml            # 实体关系记录（source → type → target）
├── business-rules/
│   ├── metric-contracts/*.yml       # 指标契约（B1）
│   ├── filters-and-conventions.yml  # 筛选纪律与约定（B3）
│   └── known-pitfalls.yml           # 已知坑（B3）
├── themes/
│   ├── movement-analysis/<tenant>.yml   # 财务移动分析 profile（见 09）
│   ├── analysis-themes.yml          # 分析主题登记（业务分析场景）
│   └── analysis-methods.yml         # 分析方法登记（可复用分析逻辑，如异常归因分析）
└── pending/                         # 草稿区：整理者写入，待人工确认
```

读取方式：经 skill 分发（所有 agent 可见、可跨 preset、可跨项目），同步直读。

## 5. 写入安全（财务场景必须）

知识错了比数据错了更危险（会污染所有下游）。所以：

| 机制 | 说明 |
|---|---|
| 草稿区 | 整理者先写 `pending/`，不直接改权威文件 |
| 冲突检测 | 与现有规则矛盾 → 标记 conflict 提审 |
| 人工确认（分级） | 口径 / 判定标准必须人工确认；术语 / 别名可自动 |
| 版本化 | 走 git，可回滚、可 diff |
| 来源标注 | 每条知识记：谁、何时、从哪提炼（会话 / 反馈 / 人工） |

### 5.1 分析主题与分析方法（知识平面资产，由 `themes` 模块维护）

分析主题与方法目录仍存放在知识平面 `knowledge/themes/`，对所有 Agent 只读共享；但维护权（登记、校验、审计、草稿确认）归独立模块 `themes`（见 [23-analysis-themes-module.md](23-analysis-themes-module.md)），`knowledge` 模块不再读写这两个文件：

- **分析主题**（`knowledge/themes/analysis-themes.yml`）：业务分析场景，只放业务场景。仓库模板带一个用 mock 数据写的示例主题 `theme.operating-movement-attribution`（经营异动归因，implemented）；租户可直接沿用、改写或删除，删除后 `themes: []` 即为空目录。Agent 能力项（编排、主题注册、报告生成、看板、记忆、可观测等）不进入主题清单。
- **分析方法**（`knowledge/themes/analysis-methods.yml`）：可复用的分析逻辑。仓库模板自带 4 步通用方法链，均标 `baseline: true` 且带 `stage`：问题拆解（M1）→ 指标设计（M2）→ 阈值与异常判定（M3）→ 异常归因分析（M4）。基线方法即使未被主题引用也不计入覆盖缺口。
- 主题通过 `methods` 引用方法；加载目录时反查方法侧 `used_by`，缺失引用记入 `coverage.broken_refs`，未被引用的**非基线**方法记入 `coverage.uncovered_methods`；基线方法另记 `coverage.baseline_methods` 与按 `stage` 排序的 `coverage.method_chain`。
- `themes` 模块的每日目录审计输出 `instance/themes/<tenant>.json` 与 `instance/reports/themes/<tenant>-<date>.md`；新增/修改主题与方法仍走草稿协议（`analysis-theme` / `analysis-method`），人工确认后合并进 YAML。
- 知识整理模块（`knowledge`）不再读写这两个文件，也不再生成主题/方法/覆盖缺口段落；其职责收敛为业务实体定义、实体关系记录与知识图谱整理日志（见 5.2）。

### 5.2 知识图谱整理与工作台展示范围

剥离主题/方法后，知识整理模块聚焦业务实体图谱：

- **资产**：`knowledge/entities/{customers,sites,products,suppliers,agreements}.yml` 的业务实体定义 + `knowledge/entities/relationships.yml` 的实体关系记录。
- **每日整理**：校验实体与关系的引用完整性、冲突与重复，产出知识图谱整理日志 `instance/reports/knowledge/<tenant>-<date>.md`（实体/关系统计、冲突、待确认草稿、未解析引用）。
- **工作台「知识库」页签**：只展示三块内容——业务实体定义、业务实体关系、知识图谱整理日志；不展示分析主题/分析方法（归「分析主题」页签），也不展示知识文件列表与 Golden Truth。
- 指标契约、业务规则、术语、移动分析 profile、Golden Truth 登记等仍是知识平面后端资产，对其他 Agent 只读共享，只是不在「知识库」页签展示。

## 6. 触发

整理者**不常驻**，按三种方式触发：

- **定时**：每晚整理当天新增会话与反馈；
- **事件**：会话被标记为「存为经验」、反馈归类完成 → 立即触发一次；
- **手动**：用户说「整理一下知识库」；

这与 Review 的定期审计会话是同一形态（定时起一个隔离会话），不另造机制。

## 7. 与通用记忆的边界

| | 通用记忆 | 业务知识平面 |
|---|---|---|
| 内容 | 个人偏好、会话上下文 | 口径、实体、业务规则 |
| 写入 | 可全自动 | 分级确认；口径不能自动改 |
| 存储 | 记忆库 | `knowledge/`（独立、可 git） |
| 使用范围 | 单个 agent / 会话 | 所有 agent、所有项目 |

结论：复用机制形态，**独立存储**。