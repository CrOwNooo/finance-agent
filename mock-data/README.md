# mock-data · 财务移动分析演示数据源

> 仅用于验证 [docs/09-movement-analysis.md](../docs/09-movement-analysis.md) 的通用内核与 profile 配置。
> 全部为合成数据（确定性 seed=20261228），不含任何真实客户/金额。
> 重新生成：`python3 mock-data/generate.py`

## 目录

```
mock-data/
├── generate.py                 # 确定性生成脚本
├── sources.yml                 # 数据源清单（租户 → 文件 / profile / 契约）
├── profiles/
│   ├── acme.yml                # 租户 A profile（结算型，A/B/C/D1/D2/D3 分段）
│   └── retail.yml              # 租户 B profile（门店零售型，不同维度体系）
├── acme/
│   ├── settle_detail.csv       # 结算明细（虚构字段名，USD 不含税）
│   └── metric-contracts.yml
└── retail/
    ├── store_sales.csv         # 门店销售明细（CNY）
    └── metric-contracts.yml
```

## 两个租户证明「方法固定、维度可配」

| | acme（结算型） | retail（门店零售型） |
|---|---|---|
| 分析对象层级 `subject.levels` | 区域 → 业务线 → 客户 → 产品 | 大区 → 门店 → 品类 |
| 叶子 `subject.leaf` | `[client, product]` | `[store, category]` |
| 分段 `segments.key` | 产品（A/B/C/D1/D2/D3） | 品类（食品/日用/家电/服饰） |
| 路径模板 | `volume_price` + `subscription` + `project` | 全部 `volume_price`，不同 steps |
| 下钻维度 | 站点类型/站点/网点、城市对/车型、L1/L3、协议 | 二级品类/店型/供应商/门店 |
| 币种与单位 | USD，`scale: 10000`，万$ | CNY，`scale: 1`，元 |
| 阈值分档 | 万$ 量级（A≥100 等） | 元量级（A≥1,000,000 等） |

## 关键列

### acme / settle_detail.csv

| 列 | 说明 |
|---|---|
| `settle_date` | 期间字段（日期） |
| `region_code` / `business_line` | 区域 / 业务线（区域间业务线不重叠） |
| `client_name` / `product_name` | 客户 / 产品 |
| `site_type` / `site_name` / `network_code` | 站点类型 / 站点 / 网点（A 组路径） |
| `city_tier` / `origin_city` / `destination_city` / `vehicle_class` | 城市类型 / 城市对 / 车型（B 组路径） |
| `category_l1` / `category_l3` | L1 / L3（C 组路径） |
| `contract_code` | 协议（D1/D2 路径） |
| `service_units` | 数量（D1/D2 为 0，验证缺数量降级） |
| `revenue_usd` | 收入（USD，列名含 tax 实为不含税） |
| `cost_usd` | 成本（USD） |
| `revenue_row_status` / `revenue_row_type` | 收入侧过滤条件（`正常` / `normal`） |
| `cost_row_status` / `cost_row_type` | 成本侧过滤条件（`正常` / `normal`） |

### retail / store_sales.csv

| 列 | 说明 |
|---|---|
| `sale_date` | 期间字段 |
| `channel` / `region` / `city` / `store_name` / `store_type` | 渠道 / 大区 / 城市 / 门店 / 店型 |
| `category` / `subcategory` / `sku_name` | 品类 / 二级品类 / SKU |
| `supplier_name` | 供应商 |
| `units_sold` | 数量（件） |
| `net_revenue_cny` / `cogs_cny` | 收入 / 成本（CNY） |
| `is_return` | 1=退货行（负收入，**保留**） |
| `record_status` | 过滤条件：只取 `正常`（`作废` 行排除） |

## 预期结果（供内核验收）

- **锚点**：`2026-10`，基期 `2026-09`；`2026-11` 仅月初少量数据（收入环比 ≈ 8% < 80%），应被判「未落完」不选为锚点。
- **YTD 同比**：`2026-01..2026-10` vs `2025-01..2025-10`。
- **7 类异动标签**：两租户均覆盖（同步改善 / 双降 / 盈利压力 / 收入收缩但毛利增加 / 收入基数异常 / 无收入 / 其他变化）。
- **守卫与降级**：
  - 负收入冲正行（acme 客户甲/单次候机厅、retail 退货行）必须参与计算，不得过滤；
  - 无成本行（acme 客户戊/尊享接待 2026-10、retail 深圳标准店/家电 2026-10）→ GM=100% → DQ 单列；
  - 零收入有成本（acme 客户癸/营销场景、retail 成都旗舰店/食品）→ 标签「无收入」+ `zero_adj`；
  - 基期为零 / 本期为零（acme 客户癸/主题活动、客户壬/品牌联名；retail 对应单元）→ 标签「收入基数异常」；
  - 「其他变化」单元 2026-09 与 2026-10 收入、毛利率完全相等；
  - 维度缺失值（空串）→ 按 `null_label` 归一（如「未标注」「未分层」「未分类」）；
  - 过滤行（acme `取消`/`refund`/`取消` 成本侧、retail `作废`）与脏日期（`2001-01-15`、`2525-12-31`）必须被契约过滤 + 时间上下界排除。
- **闭合**：因明细行是引擎聚合的原始行，量价恒等式与毛利率三层分解应在未舍入值上残差为 0（展示舍入误差 ≤ 0.01pp）。

## 使用说明

1. 先按 `docs/09-movement-analysis.md` §4.3 的校验项加载 `profiles/*.yml`；
2. 按 `metric-contracts.yml` 的过滤条件从对应 CSV 取数（期间过滤必须带上下界）；
3. 跑 `run_movement` 时以 `sources.yml` 的 `expected` 对照锚点、标签覆盖与守卫行为。
