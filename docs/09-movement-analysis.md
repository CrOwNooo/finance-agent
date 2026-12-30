# 09 · 财务移动分析（Movement Analysis）

> 本文把旧项目「财务异动分析」的**分析方式**抽象为平台级通用能力：**方法固定，维度可配**。
> 对应需求：R-MOVE-01 ~ R-MOVE-10（见 [02-requirements.md](02-requirements.md) §2.5）。

## 0. 一句话

**一套内核，多份维度契约；换公司只换配置，不换分析方式。**

| 层 | 是否随公司变 | 内容 |
|---|---|---|
| 方法内核 | **不变** | 收入/毛利率怎么算、怎么拆、怎么判异动、怎么闭合、怎么出结论 |
| 维度配置（profile） | **可变** | 分析对象层级、下钻维度、分段与路径、阈值、时间窗、字段映射 |

旧实现把「一家公司的维度」和「分析方式」写死在同一批脚本里；抽象后二者分离：
收入与毛利率的分析方式进内核，所有公司共用；维度、分类、路径、阈值进租户 profile，按公司声明。

## 1. 两层抽象

```
            租户配置（可变 · profile）                      方法内核（固定 · core）
 ┌────────────────────────────────────┐          ┌──────────────────────────────────────┐
 │ metrics       收入/成本/数量字段契约   │          │ 度量定义  R/C/GP/GM/Q/p/cu            │
 │ dimensions    维度注册表             │          │ 比较协议  环比 / YTD 同比 / 完整月锚点  │
 │ subject       分析对象层级           │─────────►│ 异动判定  7 类标签 + 异常分级          │
 │ segments      分段映射 + 下钻路径     │          │ 收入归因  量价恒等式 + 路径模板        │
 │ thresholds    体量分档 / 异常阈值     │          │ 毛利率归因 三层恒等式（结构/类内/价本） │
 │ comparison    时间窗 / 锚点规则       │          │ 守卫降级  缺数量/零基期/无成本行/冲正行 │
 │ locale        币种 / 单位 / 文案      │          │ 闭合校验  残差 = 0                    │
 │ outputs       看板 / 报告结构         │          │ 结论模板  固定骨架                    │
 └────────────────────────────────────┘          └──────────────────────────────────────┘
```

## 2. 最小输入模型（fact cube）

任何公司只需把数据整理成一张（或一组）**移动分析事实表**，就能跑同一内核：

| 列 | 含义 | 必需 |
|---|---|---|
| `period` | 期间（月） | 是 |
| `subject dims` | 分析对象层级（如区域 / 业务线 / 客户 / 产品） | 是（由配置指定） |
| `drill dims` | 下钻维度（如站点类型 / 站点 / 网点 / 城市对 / 车型 / L1 / L3） | 是（路径用到的） |
| `segment` | 分段键（如产品组 A/B/C/D） | 可选（缺省按维度值匹配映射） |
| `rev` | 收入 | 是 |
| `cost` | 成本 | 是 |
| `qty` | 数量（人次 / 趟次 / 件数） | 可选（缺失时降级，见 §3.6） |

**物化粒度**：cube 按 `segments.paths` **逐路径物化**（grain = `subject.leaf` + 该路径的 `steps` + `period`），
而不是把所有 drill 维度拼成一张全交叉大表（避免维度笛卡尔积爆炸与稀疏）。
来源表、期间字段与查询上下界由 profile 的 `source` 声明（期间过滤**必须带上下界**，防脏日期）。

**通用度量恒等式（固定）：**

```
GP = R − C
GM = GP / R            （R ≠ 0）
p  = R / Q             （Q > 0）
cu = C / Q             （Q > 0）
ΔR = R1 − R0
ΔGM = GM1 − GM0        （pp）
v_i = R_i / ΣR         （收入占比）
```

口径来源（表、过滤条件、币种、是否含税）由**指标契约**（B1）提供，profile 只引用契约 key，不内嵌 SQL。

## 3. 固定部分：通用分析协议（内核）

### 3.1 比较协议

| 项 | 规则 |
|---|---|
| 环比 | 锚点月 vs 上一完整月 |
| 同比（YTD） | 当年 1 月 ~ 最新完整月累计 vs 去年同累计月；累计 GM 按累计 R/C 加权（不是月 GM 平均） |
| 完整月锚点 | 回看 `scan_months`（默认 6）个月，取最新满足「已结束且收入环比 ≥ `rev_ratio_min`（默认 80%）」的月份 |
| 基期选择 | 锚点的上一个完整月（不一定等于锚点 − 1 个月） |
| 窗口语义 | 每个窗口（环比 / YTD 同比）**独立**跑标签、分级、归因、结论；输出中按窗口并列，不混用 |
| 人工覆盖 | 允许指定锚点，但必须记 `forced` / 原因，下游据此标注完整性 |
| 日期边界 | 期间过滤必须带上下界（防 2001/2525 类脏日期），字段由 `source.period_field` 指定 |
| 基期保护 | 基期或本期收入 ≤ 0 → 不输出百分比，显示「不适用」/「基数异常」 |
| 负收入行 | **保留**（冲正行），不得用 `rev > 0` 过滤，否则毛利率贡献整块丢失 |

### 3.2 异动判定

**7 类异动标签（纯方向符号，默认不设金额门槛）：**

| 标签 | 判定 |
|---|---|
| 同步改善 | ΔR > 0 且 ΔGM > 0 |
| 双降 | ΔR < 0 且 ΔGM < 0 |
| 盈利压力 | ΔR > 0 且 ΔGM < 0 |
| 收入收缩但毛利增加 | ΔR < 0 且 ΔGM > 0 |
| 收入基数异常，查看金额 | 仅一期收入 ≤ 0 |
| 无收入 | 两期收入均 ≤ 0 |
| 其他变化 | ΔR = 0 或 ΔGM = 0 或 ΔGM 不可算 |

> 标签只用方向符号，**不用阈值**（设门槛会把大量单元压进「其他变化」）。
> 阈值只用于「异常 / 关注 / 正常」分级，不参与标签判定。

**异常分级（阈值可配，默认模板）：**

| 档 | 本期/基期较大收入 `max(|R1|,|R0|)`（万$） | 收入相对阈值 | 收入绝对下限（万$） | 毛利率 pp 阈值 | 毛利影响额下限（万$） |
|---|---|---|---|---|---|
| A | ≥ 100 | 15% | 5 | 2pp | 2 |
| B | 20 ~ 100 | 20% | 3 | 3pp | 1 |
| C | 5 ~ 20 | 30% | 1 | 5pp | 0.5 |
| D | < 5 | 50% | 0.5 | 不判 | — |

- 定档规则：按 `bands` 的 `min` 从大到小匹配 `max(|R1|, |R0|)`，`min` 含端点。
- 收入异常：`|ΔR| ≥ 绝对下限` 且（`|环比| ≥ 相对阈值` 或 `|ΔR| ≥ 4 × 下限`）
- 毛利率异常：`|ΔGM| ≥ pp 阈值` 且 毛利影响额 ≥ 下限；任一期 GM < 0 时豁免收入门槛；D 档不判毛利率
- 体量底线：两期收入都 < 1 万$ 不单独报
- 所有阈值单位与 `locale.scale` 一致（默认万$），profile 覆盖时按同一单位解释

### 3.3 收入归因

**量价整体式（严格闭合）：**

```
Vol   = (Q1 − Q0) × P0
Price = Q1 × (P1 − P0)
Vol + Price = ΔR        残差 0
```

**路径模板（path template）——每组选一个模板 + 一条维度步骤链：**

| 模板 | 适用 | 步骤 |
|---|---|---|
| `volume_price` | 有数量的业务 | ① 量价 → ②…N 按配置的维度逐步下钻 |
| `subscription` | 订阅制（无数量） | 存续变化（终止/新签/续签）→ 月费调整 → 协议 |
| `project` | 项目制（无数量） | 项目数变化（新增/退出/存续）→ 项目单价 → 协议 |

**每个结构步骤的统一算法（固定）：** 按该步骤维度分组，输出
`rev1 / rev0 / ΔR / share1 / share0 / Δshare / gm1 / gm0`，按 `|ΔR|` 排序并取 TopN（裁剪必须标注覆盖率）。

> **闭合范围**：收入侧只有 `Vol + Price = ΔR` 是恒等式；结构步骤（share / Δshare / 分组 ΔR）是**描述性下钻**，
> 各步骤之间不可相加，也不与量价构成另一条闭合桥。需要加法闭合的只有量价恒等式与毛利率三层分解。

**量价守卫：** `Q = 0` 或基期收入 ≤ 0 → 量价不适用（给出原因），只出结构效应。

### 3.4 毛利率归因（三层恒等式）

```
第一层   GM = Σ v_i · gm_i                  v_i = 该类收入占比（不是数量占比）

第二层   ΔGM = Σ (v1 − v0) · gm0            结构效应（哪类占比变了）
             + Σ v1 · (gm1 − gm0)           类内效应（同类里毛利率变了）

第三层   gm_i = 1 − cu_i / p_i
         p 效应_i  = v1_i · [GM(p1_i, cu0_i) − GM(p0_i, cu0_i)]
         cu 效应_i = v1_i · [GM(p1_i, cu1_i) − GM(p1_i, cu0_i)]
         （v1_i 为第 i 类的本期收入占比，缺权重则量纲不是 pp）

零收入成本修正  zero_adj = −zero1 / R1 + zero0 / R0        （前提 R1 > 0 且 R0 > 0）
闭合恒等式      ΔGM = 结构 + 类内 + zero_adj      残差 0
```

**关系约定：**
- 两效应（p / cu）是**粗层总览**（卖便宜了还是成本涨了）；路径分解是**细层下钻**（沿结构维度）。
- **闭合条件**：第三层 `Σ p 效应 + Σ cu 效应 = 类内效应` 仅在**所有类都有合法数量与单价**（`Q0>0, Q1>0, R0>0, R1>0`）时成立；
  有类降级（qty=0 / 单价不可算）时，该类留在类内效应里并标「量价不适用」，不得把不完整的 p/cu 之和当作闭合值。
- 单元级「两效应」（整体 `GM(p1,cu0)−GM(p0,cu0)` 与 `GM(p1,cu1)−GM(p1,cu0)`）在该单元可算时闭合到 `GM1−GM0`；
  与五步/路径分解是**两套独立视图，不可相加**。
- 每个单元、每个步骤都要做闭合校验：`|residual| ≤ closure_tolerance_pp`（默认 0.01pp），超限阻断。
- **精度纪律**：闭合校验与对账一律在**未舍入值**上做，舍入只在展示层；对账以 SQL 独立取数合计为权威，不用舍入后的明细行累加。

**数据质量守卫（固定）：**

| 情形 | 判定（精确） | 处置 |
|---|---|---|
| 无成本行 | `R > 0` 且 `C == 0`（或 `GM ≥ 99.99%`） | 单列 `dq`，结论替换为「先核实成本入账」 |
| 毛利率越界 | `R ≠ 0` 且 `GM < −100%` | 单列 `dq`，不计入正常归因 |

> `dq` 项已包含在结构/类内效应内，**不得再作独立加项**，否则闭合失败。
> 负收入行同样参与 GM 判定（不得用 `R > 0` 过滤掉冲正行）。

### 3.5 结论模板（固定骨架）

- **四级覆盖**：大盘 → 区域（或一级分组）→ 业务线（或二级分组）→ 客户（叶子）
- **固定顺序**：本期数字（收入 + 环比 + 毛利率 + ΔGM）→ 异动标签 → 归因（带具体数字）→ 跑赢/跑输父级 → 最大拖累 / 最大拉动 → 对象计数 → 关注点 / 建议动作
- **数据质量替换**：无成本行等走专用说明，不套用常规百分比结论
- **结论强度必标**（R-ANALY-10）：已验证 / 初步判断 / 需业务确认 / 数据不足
- **禁止**：空话、无数字的定性描述、编造原因

### 3.6 守卫与降级总表

| 情形 | 处置 |
|---|---|
| 数量缺失 `qty = 0` | 量价 / 两效应不适用，只出结构，标注原因 |
| 基期或本期收入 ≤ 0 | 标签「收入基数异常」，百分比不适用 |
| 两期均无收入 | 标签「无收入」 |
| 负收入（冲正行） | 保留，不按 `rev > 0` 过滤 |
| 无成本行（GM = 100%） | DQ 单列 + 结论替换 |
| GM < −100% | DQ 单列 |
| 零收入有成本 | `zero_adj` 修正项 |
| TopN 裁剪 | 标注覆盖率 |
| 口径未定义 / 歧义 | 不猜，按 R-ANALY-09 先提问 |

### 3.7 范围过滤（scope）与重算协议

任何维度的筛选（如多选区域、选业务线、选产品）都必须在 **cube 层过滤后重跑内核**，
不得只过滤已算好的标签/结论/贡献拆解（否则大盘数字、贡献率、最大拖累、结论都会失真）。

| 输入 | 语义 |
|---|---|
| `scope` | `{ dimension_id: [values...] }` 的合取过滤；空 = 全量 |
| 输出标注 | 结果必须回显 `scope` 与是否全量（`is_full_scope`），结论中注明筛选范围 |
| 重算项 | 标签、分级、两效应、路径归因、贡献率、结论、计数，全部按过滤后的子集重算 |
| 贡献拆解 | 按筛选范围内的一级分组拆（如选 APAC+China → 拆 APAC / China），加总等于筛选后大盘 |

## 4. 可变部分：租户配置（movement profile）

| 配置块 | 作用 | 是否因公司而变 |
|---|---|---|
| `metrics` | 收入/成本/数量引用的指标契约与单位 | 是（字段/口径） |
| `dimensions` | 维度注册表：id、字段/派生、显示名、缺失值归一 | 是 |
| `subject` | 分析对象主层级与叶子粒度 | 是 |
| `segments` | 分段映射（值 → 组）+ 每组路径（模板 + 步骤链） | 是 |
| `thresholds` | 体量分档、异常阈值、TopN、体量底线 | 可覆盖（有默认） |
| `comparison` | 环比/同比窗口、锚点规则、完整月阈值 | 可覆盖（有默认） |
| `guards` | 闭合容差、DQ 边界、降级开关 | 可覆盖（有默认） |
| `locale` | 币种、单位（万$ / 元 / 万）、文案语言 | 是 |
| `outputs` | 看板/报告结构 | 可选 |

### 4.1 Profile 示例（YAML）

```yaml
theme: movement-analysis
schema_version: 1
version: 1
tenant: acme
owner: finance-bp

source:
  truth: gt.settle_detail              # Golden Truth 登记册引用
  period_field: settle_date
  period_grain: month
  time_bounds: { required: true }      # 期间查询必须带上下界（防脏日期）
  cube:                                # D 平面物化声明
    grain: per_segment_path            # per_segment_path | full_cross
    freshness: { sla: 26h, on_stale: refresh }

metrics:
  revenue: { contract: metric.net_revenue }
  cost:    { contract: metric.net_cost }
  qty:     { contract: metric.service_qty, optional: true }

comparison:
  anchor:
    policy: last_complete_month        # 已结束 + 收入环比 ≥ rev_ratio_min
    rev_ratio_min: 0.80
    scan_months: 6
    base: previous_complete_month
    override: { allow: true, requires_reason: true }
  windows:
    - { id: mom, type: current_vs_prev }
    - { id: ytd, type: ytd_vs_prior_year }

dimensions:
  - { id: region,        field: region_code,         label: 区域,     null_label: 未标注 }
  - { id: business_line, field: business_line,       label: 业务线,   null_label: 未标注 }
  - { id: client,        field: client_name,         label: 客户,     null_label: 未标注 }
  - { id: product,       field: product_name,        label: 产品,     null_label: 未标注 }
  - { id: site_type,     field: site_type,           label: 站点类型, null_label: 未标注 }
  - { id: site,          field: site_name,           label: 站点,     null_label: 未标注 }
  - { id: network,       field: network_code,        label: 网点,     null_label: 未标注 }
  - { id: city_type,     field: city_tier,           label: 城市类型, null_label: 未标注 }
  - { id: citypair,      concat: [origin_city, "→", destination_city], label: 城市对, null_label: 未标注 }
  - { id: carlevel,      field: vehicle_class,       label: 车型,     null_label: 未标注 }
  - { id: l1,            field: category_l1,         label: L1,       null_label: 未分层 }
  - { id: l3,            field: category_l3,         label: L3,       null_label: 未分层 }
  - { id: agreement,     field: contract_code,       label: 协议,     null_label: 无协议 }

subject:
  levels:                              # 每层可为单维度或复合维度（复合层解决交叉维度）
    - [region]
    - [business_line]
    - [client]
    - [product]
  leaf: [client, product]

segments:
  key: product
  unmapped: fail                       # fail | bucket（默认 fail，防止静默误分类）
  mapping:
    A:  [云端候机厅, 单次候机厅, 快速通道, 嘉宾接待, 尊享接待, 优先通行, 列车餐食]
    B:  [专车接送, 城市快车, 包车出行, 跨城接送, 车联增值]
    C:  [电子券, 支付立减, 通用礼券, 精选好物, 健康权益, 酒店住宿, 演出票务]
    D1: [会籍服务费, 品牌联名, 年度会员, 出行权益卡]
    D2: [系统运维服务, 主题活动, 营销场景]
    D3: [出行管家, 权益礼包, 其他服务]
  paths:
    A:  { template: volume_price, steps: [site_type, site, network] }
    B:  { template: volume_price, steps: [city_type, citypair, carlevel, network] }
    C:  { template: volume_price, steps: [l1, l3, network] }
    D1: { template: subscription, steps: [agreement] }
    D2: { template: project,      steps: [agreement] }
    D3: { template: volume_price, steps: [network] }

thresholds:
  bands:                               # 按 min 降序匹配 max(|R1|,|R0|)；单位 = locale.scale
    - { id: A, min: 100, rev_pct: 0.15, rev_abs: 5,   gm_pp: 2,    gp_abs: 2 }
    - { id: B, min: 20,  rev_pct: 0.20, rev_abs: 3,   gm_pp: 3,    gp_abs: 1 }
    - { id: C, min: 5,   rev_pct: 0.30, rev_abs: 1,   gm_pp: 5,    gp_abs: 0.5 }
    - { id: D, min: 0,   rev_pct: 0.50, rev_abs: 0.5, gm_pp: null }
  volume_floor: 1
  label_mode: sign                     # 纯方向
  topn: { site: 10, citypair: 10, l3: 10, network: 8 }

guards:
  no_cost_max_gm: 0.9999
  gm_min: -1.0
  closure_tolerance_pp: 0.01
  closure_tolerance_amount: 0.0001
  negative_revenue: keep
  qty_zero: degrade
  round_policy: check_before_round

locale:
  currency: USD
  scale: 10000                         # 展示单位换算（1 万 = 10000）
  display_unit: 万$
  tax: excluded

outputs:
  - dashboard.movement
  - report.movement_summary
```

### 4.2 维度注册表规则

- 每个维度声明 `id / field（或 concat 派生） / label / null_label`；复合维度用 `concat: [列或常量...]` 声明（不写方言相关 SQL 表达式）。
- `subject.levels` 是有序层级列表，**每层可为复合维度**（如 `[region, business_line]`），用于表达交叉维度而非强制树形父子。
- `subject.leaf` 是归因下钻的叶子粒度（如 `[client, product]`）；`segments.paths` 的 drill 步骤在叶子单元内执行，父级只做汇总。
- 缺失值按 `null_label` 统一归一（如空串 → 「未标注」），保证分组稳定。
- `field` 指 fact cube 的列名（由 `source` + 指标契约映射到源字段）；profile 校验时必须确认每个被引用的维度都存在。
- 换一家公司 = 改 `dimensions` + `subject` + `segments`，**内核零改动**。

### 4.3 分段与路径规则

- `segments.key` 指向一个维度（或 fact 的 `segment` 列）；`mapping` 是值 → 组。
- `paths` 为每个组指定 `template` 与 `steps`（有序维度链，引用 `dimensions` 的 id）。
- `unmapped: fail`（默认）时，出现映射外的值必须阻断并列出未映射值；`unmapped: bucket` 时归入显式 `未分组` 桶并标注。
  不允许静默落入某个默认业务组。
- 模板只有三种（`volume_price` / `subscription` / `project`）；新增业务形态 = 新增模板，不改内核其余部分。
- **profile 校验（加载即验）**：维度 id 唯一、映射值不重叠、`steps` 引用的维度存在、每个 segment 有对应 path、
  阈值字段完整且 `bands` 按 `min` 递减、`closure_tolerance_*` 为正。

## 5. 与平台平面的映射

| 平面 | 承担 | 说明 |
|---|---|---|
| B 知识平面 | `knowledge/themes/movement-analysis/<tenant>.yml` | profile 是文件资产；维度/路径/阈值属判定标准，变更走整理者 + 人工确认 + 版本 |
| D 数据平面 | 物化 movement cube（按 `segments.paths` 逐路径物化，grain = subject.leaf + 路径 steps × 月）与指标表 | 收入/成本/数量来自指标契约；质量门含 consistency（闭合、对账） |
| A 分析平面 | 执行确定性内核，产出标签/归因/结论/看板 | LLM 只做需求翻译、解释与追问，**不重算** |
| C 治理平面 | 闭合校验、跨主题一致性审计、反馈回流 | 闭合失败即阻断 |
| G 租户装配 | 新公司 = 填 profile → 物化 → 验收 | 见 §6 |

**新公司接入链路：**

```
凭据 → 表清单 → 指标契约（R / C / Q）→ movement profile（维度/分段/路径/阈值）
  → Data Agent 物化 movement cube → 内核跑锚点月
  → 闭合/对账质量门 → 看板 / 报告 / IM 卡片
```

### 5.1 引擎接口与输出契约（DSH 整合包的最小面）

| 接口 | 输入 | 输出 |
|---|---|---|
| `validate_profile` | profile 路径 / 对象 | `ok` 或错误清单（§4.3 校验项） |
| `run_movement` | `tenant, windows?, scope?, anchor?, base?` | 结构化结果 JSON（见下） |
| `render_movement` | 结果 JSON + 视图参数 | 只读看板 / 报告 / IM 卡片 |
| `get_profile` / `list_themes` | tenant | 当前生效的 profile 与版本 |

`run_movement` 结果 JSON 顶层字段（固定，供下游渲染与 Agent 引用）：

```yaml
tenant: acme
profile_version: 1
windows: [mom, ytd]
anchor: 2026-10
base: 2026-09
scope: {}                    # 回显筛选条件
is_full_scope: true
overall: { rev1, rev0, d_rev, gm1, gm0, d_gm, label, verdict, eff, ytd }
levels:                      # subject.levels 从高到低，每级元素带同一套字段
  - { level: region, key: [APAC], rev1, ..., label, verdict, eff, children_count, top_drag, top_lift }
  - { level: business_line, key: [APAC, Nova APAC], ... }
  - { level: client, key: [APAC, Nova APAC, 客户A], ... }
leafs:                       # subject.leaf 单元：标签 + 两效应 + 路径归因
  - { key: [APAC, Nova APAC, 客户A, 云端候机厅], segment: A, label, verdict, eff,
      path: { template: volume_price, steps: [ { dim: site_type, items: [...] }, ... ] } }
conclusions: { overall: "...", regions: [...], business_lines: [...], clients: [...] }
quality: { closure: [...], dq: [...], warnings: [...] }
```

- 所有百分比/pp/金额字段带固定单位约定（金额按 `locale.scale`，pp 保留 2 位展示、校验用未舍入值）。
- 每个结论带 `strength`（已验证 / 初步判断 / 需业务确认 / 数据不足）。
- 闭合或对账失败时 `quality.closure` 非空且 `status: blocked`，不得输出看板。

## 6. 验收（换公司只改配置）

| 项 | 标准 |
|---|---|
| 闭合 | 所有可算步骤 `residual ≤ 0.01pp`；大盘残差 0（未舍入值上校验） |
| 对账 | 各分段加总 = 大盘（SQL 独立取数，残差 < 0.01），不得用舍入明细累加对账 |
| 标签 | 纯方向 7 类，无金额门槛；环比与 YTD 各自独立判定 |
| 降级 | `qty=0` / 基期≤0 / 无成本行 / 负收入 均有明确输出 |
| 筛选重算 | 任意维度 `scope` 过滤后标签/归因/贡献/结论按子集重算并回显范围 |
| 可替换 | 同一内核换一套维度配置（含复合层级），输出结构不变 |
| 可追溯 | 每个数字可回答契约版本、快照、口径 |

## 7. 抽象来源对照（旧实现模式 → 新结构）

> 仅作抽象来源对照，不涉及旧实现源码与生产字段；本项目为 clean slate。

| 旧实现模式 | 抽象后 |
|---|---|
| 取数脚本硬编码表名 / 字段 / 过滤条件 | `metrics` + 指标契约 |
| 分组脚本硬编码各组明细维度 | `segments.paths` + `dimensions` |
| 路径脚本硬编码固定步骤与量价 | `volume_price` 模板 + `steps` |
| 毛利率脚本硬编码三层分解 | 内核「毛利率归因」（固定） |
| 标签脚本硬编码分档阈值 | 内核「异动判定 / 两效应」+ `thresholds` |
| 结论脚本硬编码文字模板 | 内核「结论模板」（固定骨架） |
| 硬编码区域 / 业务线层级 | `subject.levels` |

## 8. 需求索引

需求编号与验收标准以 [02-requirements.md](02-requirements.md) §2.5 为准（R-MOVE-01 ~ R-MOVE-10），本文不重复维护定义。
