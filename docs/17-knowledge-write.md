# 17 · 知识平面写入协议

> 对应 P1 缺口：pending 草稿格式、冲突检测算法、确认渠道、实体归一匹配规则、多 agent 并发串行机制、知识落仓库还是租户目录。

## 1. 知识落哪里

| 资产 | 位置 | 版本化 |
|---|---|---|
| 租户业务知识（契约 / 实体 / 规则 / 主题 profile / Golden Truth 登记册） | 租户目录 `knowledge/`（运行时可写，需确认） | 每次确认写入 `knowledge/.history/<file>.<ts>.yml`，并可由部署方纳入 git |
| 业务实体关系记录（由 `knowledge` 模块维护） | 租户目录 `knowledge/entities/relationships.yml` | 同上（写入 `knowledge/.history/`） |
| 分析主题 / 分析方法（由 `themes` 模块维护） | 租户目录 `knowledge/themes/analysis-themes.yml`、`analysis-methods.yml` | 同上（写入 `knowledge/.history/`） |
| 草稿 | 租户目录 `pending/<draft_id>.json` | 不版本化，确认/拒绝后归档到 `pending/.archive/` |
| 平台级模板/默认值 | 包内 `templates/`（只读） | 随包版本 |

> 开源包的「仓库」只放模板与合成数据；真实租户知识在租户目录，不进入产品仓库（避免把客户知识提交进 git）。

## 2. 草稿格式（`pending/<draft_id>.json`）

Schema：`packages/core/schemas/knowledge-draft.schema.json`。

```json
{
  "draft_id": "draft-01J...",
  "kind": "metric-contract",
  "key": "metric.net_revenue",
  "trust": "untrusted",
  "source": { "kind": "feedback", "ref": "fb-...", "captured_at": "2026-12-28T10:00:00Z", "actor": "finance-analyst" },
  "content": "key: metric.net_revenue\n...",
  "state": "pending",
  "conflicts_with": []
}
```

- `kind`：`metric-contract | entity | entity-relationship | business-rule | movement-profile | glossary | analysis-theme | analysis-method`。
- 归属：`analysis-theme` / `analysis-method` 由 `themes` 模块维护（[23-analysis-themes-module.md](23-analysis-themes-module.md)），其余 kind 由 `knowledge` 模块维护；每个模块的确认入口只接受自己的 kind，跨模块确认返回 `wrong-draft-kind`。
- `trust` 固定 `untrusted`（外部数据进入知识平面的边界，见 12 §3）。
- 写入方式：独占创建（`wx`），同名不覆盖；写入即记审计。
- 草稿对普通 agent 不可见（读侧只读 `knowledge/`）；只有整理者/审核者可见 `pending/`。

## 3. 冲突检测算法

确认前对草稿与现有权威文件做冲突检测：

1. **解析**：把 `content` 解析为目标 kind 的 YAML 对象；解析失败 → `invalid-content`。
2. **键匹配**：按 `kind` 定位现有条目（`metric-contract` → `contracts[key]`；`entity` → `entities[id]`；`entity-relationship` → `relationships[id]`；`business-rule` → `rules[id]`；`movement-profile` → 同租户 profile；`analysis-theme` → `themes[id]`；`analysis-method` → `methods[id]`）。
3. **冲突类型**：

| 类型 | 判定 | 处理 |
|---|---|---|
| `duplicate` | 现有条目与草稿规范化 JSON 完全相等 | 合并为 no-op，草稿标记 `confirmed`（无需改文件） |
| `contradiction` | 同 key 的 `definition` / `filters` / `rule` / `mapping` 任一不同，且无版本升级说明 | `state=conflict`，提审（人工裁决） |
| `version-bump` | 同 key 且 `version` 大于现有版本，且仅新增可选字段或修正 | 允许，需人工确认（口径类）或自动（术语/别名类） |
| `overlap` | 实体别名在多个实体间重复，或分段映射值重叠 | `state=conflict` |
| `orphan-ref` | 引用的契约/维度/truth 不存在，或关系的 `source` / `target` 实体不存在 | 拒绝，返回缺什么 |

规范化：YAML → 对象 → 键排序 → JSON（去除 `used_by`、`note` 等派生字段）后比较。

- `analysis-theme` / `analysis-method` 由 `themes` 模块确认，分别合并进 `knowledge/themes/analysis-themes.yml` 的 `themes` 列表或 `analysis-methods.yml` 的 `methods` 列表：按 `id` 命中则替换，否则追加；新条目会重新参与主题-方法引用反查与覆盖缺口计算。`themes` 停用时这两种草稿的提报与确认返回 `module-disabled`。
- `entity` / `entity-relationship` 由 `knowledge` 模块确认：`entity` 合并进对应实体类型文件（按 `id` 命中替换，否则追加），`entity-relationship` 合并进 `knowledge/entities/relationships.yml` 的 `relationships` 列表（按 `id` 命中替换，否则追加）。`knowledge` 停用时这两种草稿的提报与确认返回 `module-disabled`。

4. **分级确认**（R-KNOW-10）：
   - 自动确认：术语（glossary）、实体别名新增（不改变 canonical）。
   - 人工确认：口径（metric-contract）、判定标准、筛选纪律、主题 profile、实体合并。

## 4. 确认渠道

| 渠道 | 适用 | 行为 |
|---|---|---|
| IM 卡片（如 `dsh-im` 已安装） | 日常人工确认 | 卡片展示草稿 diff、冲突、来源；按钮：确认 / 拒绝 / 修改 |
| CLI / 工具 | 运维与本地 | `confirmDraft(draftId, { actor, decision, reason })` |
| 文件 PR（部署方把 `knowledge/` 纳入 git 时） | 审计友好 | 草稿转成对知识文件的 patch，走 PR review；合并后由同步任务确认 |
| 工作台 API | 主题/方法草稿与实体/关系草稿分流 | 主题/方法走 `POST /finance-agent/api/themes/drafts/<draftId>/confirm`；实体/关系走 `POST /finance-agent/api/knowledge/drafts/<draftId>/confirm`（`entity` / `entity-relationship`）；跨模块返回 `wrong-draft-kind` |

确认动作统一落审计：`{ action: 'knowledge-confirm', draft_id, decision, actor, at, diff_hash }`；确认后写 `knowledge/` 并追加历史版本。

## 5. 多 agent 并发写串行机制

- **唯一写入口**：所有写先落 `pending/`（独占创建，无冲突）。
- **串行应用**：确认/应用阶段由一个租户级写锁（`knowledge.lock` 文件锁 + 进程内队列）串行执行；每个确认动作在锁内完成「读现状 → 冲突检测 → 写临时文件 → rename 原子替换 → 写历史 → 记审计」。
- **乐观并发**：确认时若发现文件自草稿创建后已被改动（文件 mtime/hash 变化），重新跑冲突检测；仍冲突则返回 `conflict-retry`，不覆盖。
- 整理者（异步 agent）不直接改 `knowledge/`；它只写 `pending/`。
- 单写者锁等待超时（5s）→ 返回 `knowledge-busy`，由调用方稍后重试。

## 6. 实体归一匹配规则

输入一个名称，按以下顺序匹配（命中即停）：

1. **精确匹配**：`canonical` 或任一 `alias` 完全相等。
2. **规范化匹配**：去首尾空白、全角转半角、大小写折叠、压缩连续空白后相等。
3. **别名表**：规范化后的别名命中。
4. **未命中**：返回 `{ matched: false, reason: 'unresolved-entity', name }`；**不静默新建实体**，由人工/整理者创建草稿。
5. 冲突（同一名称匹配多个实体）→ 返回 `ambiguous-entity` 并列出候选，不猜测。

匹配结果带 `entity_id` 与 `matched_by`（exact / normalized / alias），供报告溯源。
