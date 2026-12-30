# 18 · Review 与反馈状态机

> 对应 P1 缺口：意见归集数据模型、三类归因规则、工单/需求簿格式与状态流转、通知模板、审计会话的输入与输出格式。
> 反馈条目 schema：`packages/core/schemas/feedback-item.schema.json`。

## 1. 反馈归集数据模型

`feedback.jsonl` 每行一条（append-only），对应 `store.sqlite` 表 `feedback`：

```json
{
  "id": "fb-01J...",
  "target": "report.movement_summary/2026-10",
  "text": "客户甲的毛利率为什么包含无成本行？",
  "author": "alice",
  "created_at": "2026-12-28T10:00:00Z",
  "state": "new",
  "category": null,
  "ticket": null,
  "notified_at": null
}
```

字段：`id / target / text / author / created_at / state / category / ticket / notified_at`；可选 `dedupe_of`、`reason`、`resolution`。

## 2. 三类归因规则

归类（`category`）是确定性规则 + 人工可修正：

| 归类 | 判定线索（关键词/来源，大小写不敏感） | 去向 |
|---|---|---|
| `口径问题` | 契约/定义/口径/口径不一致/公式/筛选/含税/未税/filter/contract/definition | 改指标契约（走知识平面草稿）+ 影响面分析（ADR-0002） |
| `数据问题` | 数据/缺失/未落完/不对/刷新/延迟/重复/row/count/stale | 数据质量工单（Data Agent） |
| `解读问题` | 结论/表述/报告/文案/模板/归因/建议/结论强度 | 改报告模板/分析框架（分析 Agent） |

- 命中多个类别 → 取优先级 `口径问题 > 数据问题 > 解读问题`，并记录候选；无命中 → 默认 `解读问题` 并标 `needs-human-triage`。
- 人工可改归类（写审计），修改后不再自动覆盖。

## 3. 状态机

```
new ──归类──► triaged ──去重──► deduped（合并到已有工单）
  │               │
  │               └──开单──► ticketed ──人工确认──► confirmed ──排期──► scheduled
  │                                                                       │
  │                                                                       ▼
  │                                                                  in-progress ──► done
  │                                                                       │
  └────────────────── 拒绝/无效 ─────────────────────────────────────► rejected
```

| 状态 | 含义 | 触发 | 记录 |
|---|---|---|---|
| `new` | 已归集，未处理 | 入口写入 | — |
| `triaged` | 已归类 | 规则/人工 | `category` |
| `deduped` | 与已有工单同类合并 | 去重规则 | `dedupe_of` |
| `ticketed` | 已生成工单/需求 | 开单 | `ticket` |
| `confirmed` | 人工确认工单 | 人工 | `actor` |
| `scheduled` | 已排期 | 人工/看板 | `milestone` |
| `in-progress` | 处理中 | 处理方 | — |
| `done` | 已闭环 | 处理完成 | `resolution` |
| `rejected` | 不采纳 | 人工 | `reason` |

**去重规则**：同一 `target` 且同 `category` 且文本规范化（去空白/大小写）相同或编辑距离 ≤ 2 → `deduped`，合并到已有工单的 `sources` 列表。

**闭环回告**：进入 `done` 时向 `author` 回告（IM 通道可用则发卡片，否则记录待回告）；`notified_at` 记录回告时间；只有回告后才算闭环（R-GOV-06）。

## 4. 工单 / 需求簿格式

`tickets` 表（见 13 §3）+ 可选 YAML 导出：

```yaml
id: T-20261228-001
kind: data-quality          # requirement | data-quality | template-change
title: 客户甲毛利率包含无成本行
body: 报告 2026-10 中客户甲/云端候机厅 2026-10 成本为 0，应按 DQ 单列。
state: confirmed            # open | confirmed | scheduled | in-progress | done | rejected
sources: [fb-01J...]        # 关联反馈
owner: data-agent
created_at: 2026-12-28T10:05:00Z
updated_at: 2026-12-28T10:05:00Z
```

状态流转与 §3 一致；每次变更写审计与 `updated_at`。

## 5. 通知模板

| 事件 | 模板 id | 字段 |
|---|---|---|
| 反馈已归集 | `feedback-received` | `id, target, author, state` |
| 工单已创建 | `ticket-created` | `ticket, kind, title, category, link` |
| 需要人工确认 | `ticket-confirm-required` | `ticket, title, source, actions:[confirm,reject]` |
| 已闭环回告 | `feedback-closed` | `id, ticket, resolution, link` |
| 质量门阻断 | `quality-gate-failed` | 见 16 §5.1 |

通道接口与降级同 16 §5.2（IM 缺失 → log 通道 + 待回告标记）。

## 6. 审计会话输入与输出

**形态**：独立隔离会话（定时触发，如每周一次；`ctx.subagents` fresh 会话），只读，不自动改任何东西（R-GOV-03）。

### 6.1 输入

```json
{
  "tenant": "acme",
  "period": { "from": "2026-12-21", "to": "2026-12-28" },
  "scope": {
    "contracts": ["knowledge/metrics/acme-contracts.yml"],
    "themes": ["knowledge/themes/movement-analysis/acme.yml"],
    "reports": ["artifacts/movement_summary/2026-10/"],
    "runs": ["runs/run-20261228-001.json"]
  },
  "checks": ["口径一致性", "结论强度", "引用完整性", "资产 stale", "孤儿资产"]
}
```

### 6.2 输出

```json
{
  "audit_id": "audit-20261228-001",
  "tenant": "acme",
  "period": { "from": "2026-12-21", "to": "2026-12-28" },
  "summary": { "passed": 4, "warned": 1, "failed": 1 },
  "findings": [
    {
      "check": "口径一致性",
      "severity": "high",
      "evidence": ["report 2026-10 引用 metric.net_revenue v1，主题引用 v2"],
      "expected": "同一指标引用同一契约版本",
      "actual": "版本不一致",
      "suggestion": "重跑受影响主题或更新报告契约引用"
    }
  ],
  "todos": [
    { "id": "todo-1", "owner": "finance-analyst", "title": "重跑 2026-10 移动分析报告" }
  ]
}
```

- 输出只写审计报告与待办（`artifacts/audit/<audit_id>/report.json` + 审计事件），不改契约/看板/数据。
- 发现的待办可转为工单（人工确认后）。
