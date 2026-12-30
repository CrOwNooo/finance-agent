# 16 · 质量门规则 DSL

> 对应 P1 缺口：5 个维度各自的输入与阈值规则、冷启动策略、阻断后放行/流转、告警模板与通道接口。
> 规则集 schema：`packages/core/schemas/quality-gate.schema.json`。

## 1. 规则集结构

```yaml
checks:
  completeness: { enabled: true, blocking: true, rule: row_count_vs_baseline, threshold: 0.9, window: 7d }
  timeliness:   { enabled: true, blocking: true, rule: max_age, threshold: 26, window: 1d }
  variance:     { enabled: true, blocking: true, rule: rev_mom_drop, threshold: 0.2, window: 1m }
  consistency:  { enabled: true, blocking: true, rule: accounting_identity, expect: "rev - cost = gp" }
  drift:        { enabled: true, blocking: false, rule: contract_sql_hash, expect: "sha256(contract.sql) unchanged" }
```

每个检查的通用字段：

| 字段 | 含义 |
|---|---|
| `enabled` | 是否启用 |
| `blocking` | 失败是否阻断（`block`）；false 时只告警（`warn`） |
| `rule` | 规则 id（见下表） |
| `threshold` | 数值阈值（语义由规则定义） |
| `window` | 比较窗口（如 `7d`、`1m`、`1d`） |
| `expect` | 期望表达式或快照引用 |

## 2. 五个维度的输入与阈值

| 维度 | 输入 | 默认规则 | 通过条件 | 失败输出 |
|---|---|---|---|---|
| completeness | 本次输出行数/分区、上期基数（`baseline`） | `row_count_vs_baseline` | `actual_rows >= threshold × baseline_rows`（默认 0.9）；期间分区齐全 | 期望行数、实际行数、缺失分区 |
| timeliness | 源数据落库时间 `landed_at`、检查时间、`sla` | `max_age` | `now - landed_at <= sla`（小时） | 期望 SLA、实际延迟 |
| variance | 本期与上期聚合（收入、成本、行数） | `rev_mom_drop` | `|ΔR/R0| <= threshold`（默认 0.2）且成本未同步异常；防「收入骤降而成本不变 = 未落完」 | 期望波动上限、实际波动、两侧数值 |
| consistency | 勾稽关系（如 `rev - cost = gp`、分段加总 = 大盘、闭合残差） | `accounting_identity` | `|residual| <= tolerance`（默认 0.01pp / 0.01 金额） | 期望恒等式、实际残差、超出项 |
| drift | 契约 SQL 哈希、列清单、维度值域 | `contract_sql_hash` | 与登记快照一致 | 变化字段、旧值/新值 |

规则可组合：`checks` 中每个维度可换成自定义 `rule` id（由质量门注册表解析）；未注册的 rule → 加载即报 `gate-rule-unknown`。

## 3. 冷启动策略（首期无基线）

当历史基线不存在（新租户、新管道、新维度）时：

| 维度 | 冷启动行为 |
|---|---|
| completeness | 不比较基线，改为结构检查（必需列非空、期间覆盖完整）；通过并记录 `baseline_seeded`，本次行数成为基线 |
| timeliness | 只检查源数据落库时间存在且 ≤ SLA；无 `landed_at` 记 `warn`（不阻断） |
| variance | 跳过（无上期），记录 `skipped-cold-start` |
| consistency | 照常执行（恒等式不依赖历史） |
| drift | 记录当前 SQL 哈希为基线快照 |

冷启动只对前 `N=3` 次成功运行生效；之后必须有基线，否则 `blocked`（提示基线缺失）。

## 4. 阻断后的放行与流转

```
gate 失败
  ├─ blocking=false → 记录 warn，继续执行，发布带告警标记
  └─ blocking=true  → 运行置 blocked，产物不切换，不发布
        ├─ 自动重试（可重试错误）→ 仍失败
        ├─ 唤起处置会话（Data Agent 隔离会话）：给出原因/期望/实际/建议动作
        ├─ 人工放行（override）：必须提供 reason 与 actor，写审计，运行标记 overridden
        └─ 推告警（通道接口见 §5）
```

- 放行（override）只能由人工触发；记录 `{ run_id, gate, actor, reason, at }` 到 `audit_log`。
- 放行后产物仍标记 `gates_overridden: true`，下游报告必须展示该标记。
- 阻断/放行/重试事件都进审计。

## 5. 告警模板与通道接口

### 5.1 告警消息模板

```json
{
  "template": "quality-gate-failed",
  "tenant": "acme",
  "pipeline": "settle_daily",
  "run_id": "run-20261228-001",
  "step_id": "gate",
  "check": "variance",
  "expected": "|ΔR/R0| <= 0.20",
  "actual": "ΔR/R0 = -0.62 (R1=120000, R0=315000)",
  "action": "检查 2026-10 源数据是否未落完；确认后可人工放行",
  "links": { "run": "runs/run-20261228-001.json" }
}
```

固定字段：`template / tenant / pipeline / run_id / step_id / check / expected / actual / action / links`。
渲染通道各自负责（IM 卡片、邮件、Webhook），模板文本统一由质量门生成。

### 5.2 通道接口

```ts
interface AlertChannel {
  readonly id: string            // im | webhook | log
  send(message: AlertMessage): Promise<{ ok: boolean; error?: string }>
}
```

- 通道从 `ctx.get('...')` 探测（如 IM 服务缺失 → 降级为 `log` 通道，写审计与日志）。
- 发送失败不阻断管道（已阻断）；失败记 `audit_log` 并重试一次。
- 同一 `(run_id, check)` 告警去重（窗口 1 小时），避免刷屏。
