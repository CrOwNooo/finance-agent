# 23 · 分析主题与方法模块（themes）

> 目标：把「分析主题」与「分析方法」从知识整理模块中剥离，作为独立、可开关的第七个 Agent 模块 `themes`；
> 目录的维护权（登记、校验、草稿确认）、每日审计、工具包、preset、API 与控制台页签归该模块所有；
> 目录文件仍存放在知识平面 `knowledge/themes/`，对所有 Agent 只读共享；
> 知识整理模块回归知识文件、草稿与知识摘要本身。
> 本模块已完成设计与实现；验收见 §10，代码实施记录见 §11。

## 1. 定位与边界

| 项 | 归属 |
|---|---|
| 分析主题（业务分析场景）与方法（可复用分析逻辑）的登记、校验、覆盖缺口 | `themes` 模块 |
| 业务实体定义、业务实体关系记录与知识图谱整理日志（工作台「知识库」页签只展示这三类内容）；其他知识平面资产（契约 / 规则 / 术语 / 移动分析 profile / Golden Truth）仍由知识平面承载，不在该页签展示 | `knowledge` 模块 |
| 消费目录做分析（下钻、归因、报告） | `analyst` 模块 |
| 根据需求命中与目录缺口产出自我强化建议 | `rsi` 模块（只读目录，不写目录） |
| 治理看板、质量门、反馈与工单 | `governance` 模块 |

边界规则：

- **主题只放业务分析场景**：仓库模板带 1 个用 mock 数据写的示例主题 `theme.operating-movement-attribution`（经营异动归因，implemented），租户可沿用、改写或删除；不含任何真实公司业务主题。Agent 能力项（编排、主题注册、报告生成、看板、知识库/记忆、可观测、Web 门户、Office 文件等）不进主题清单，仍记在 Agent 能力迭代表。
- **方法可被多主题复用**：主题通过 `methods` 引用方法，加载时反查方法侧 `used_by`；缺失引用记 `coverage.broken_refs`。未被引用的非基线方法记 `coverage.uncovered_methods`；标了 `baseline: true` 的基线方法（模板中的 4 步通用方法链）不计入覆盖缺口，另记 `coverage.baseline_methods` 与 `coverage.method_chain`。
- **模块只维护目录**：不跑分析、不改业务数据、不自动确认草稿；新增/修改主题与方法仍走未信任草稿 + 人工确认（[17-knowledge-write.md](17-knowledge-write.md)）。
- **目录对所有 Agent 只读共享**：`analyst`、`rsi`、`knowledge` 读取目录不受 `themes` 开关影响；`themes` 关闭只停写、停审计、停分派。

## 2. 模块声明

| 项 | 值 |
|---|---|
| 模块 id | `themes` |
| preset | `finance-themes` |
| 名称 | 分析主题与方法 Agent |
| 描述 | 维护分析主题与分析方法目录：主题/方法登记、引用完整性校验、覆盖缺口与每日目录摘要 |
| 默认每日时间（Asia/Shanghai） | `08:15`（在 `review` 08:00 之后、`rsi` 08:30 之前） |
| 工具包 | `@finance-agent/tools-themes` |
| preset 声明 | `packages/bundle/cordis.patch.yml` 的 `preset-finance-themes`（order 26，persona 单一来源，挂 `tools-themes` 与压缩组） |
| 统一入口 | `finance_dispatch` 的 `module` 枚举加入 `themes`；`finance_modules` / `finance_run_module` 描述同步 |

模块注册表 `DEFAULT_MODULES` 增加第七项；`finance_dispatch`、`finance_run_module`、控制台模块卡片与 `tools/check_repo.py` 的 preset 清单同步到 7 个模块 / 7 个 preset。

### 2.1 工具清单（`@finance-agent/tools-themes`）

| 工具 | 作用 |
|---|---|
| `list_analysis_themes` | 列出分析主题（可按 `implemented` / `planned` / `all` 过滤），带引用方法与覆盖缺口 |
| `list_analysis_methods` | 列出分析方法（可按 id 读取单个），带输入、步骤、产出、证据要求与易错点 |
| `get_analysis_coverage` | 返回目录覆盖：主题总数/已落地/规划中、方法总数、未被引用方法、断链引用 |
| `propose_theme_draft` | 写一条 `analysis-theme` 未信任草稿到 `pending/` |
| `propose_method_draft` | 写一条 `analysis-method` 未信任草稿到 `pending/` |
| `list_theme_drafts` | 列出 `pending/` 中归属 `themes` 的草稿（`analysis-theme` / `analysis-method`） |
| `run_themes_audit` | 立即触发 `themes` 模块的确定性目录审计（等价于 `finance_run_module` 的 `themes`） |

工具名与其余泳道保持两两无交集；`tools-knowledge` 不再注册 `list_analysis_themes` / `list_analysis_methods`。

## 3. 目录资产

### 3.1 存储位置（仍在知识平面，维护权归 themes 模块）

| 文件 | 内容 |
|---|---|
| `<tenant>/knowledge/themes/analysis-themes.yml` | 业务分析场景登记：`id/code/name/scenario/status/priority/methods/metrics/dimensions/outputs/owners/keywords/notes`；模板含 1 个 mock 示例主题 |
| `<tenant>/knowledge/themes/analysis-methods.yml` | 可复用分析方法：`id/code/stage/baseline/name/intent/when_to_use/inputs/steps/outputs/evidence/pitfalls`，文件级 `strength_labels`；模板含 4 步基线方法链 |

- 模板位置保持 `packages/core/templates/tenant/knowledge/themes/`（新租户初始化时复制）。模板主题目录带 1 个 mock 数据示例主题（见 3.3），方法目录带 4 步通用基线方法链，均不含真实公司业务场景。
- `knowledge/themes/movement-analysis/<tenant>.yml` 是移动分析 profile，仍属知识平面、仍归 `knowledge` 模块，不归 `themes` 模块。
- 目录文件由 `themes` 模块维护（校验、审计、草稿确认写入）；`knowledge` 模块不再读写这两个文件，`knowledge-organizer` 的每日摘要不再包含分析主题/分析方法/覆盖缺口段落。
- 因为文件仍在知识平面，`analyst`、`rsi` 等模块的只读读取路径不变。

### 3.2 加载与校验

- 加载器仍为 `packages/core/lib/analysis-themes.js`（`loadAnalysisCatalog` / `listAnalysisThemes` / `listAnalysisMethods`），路径保持 `knowledge/themes/*`，租户文件缺失时回退模板。
- 返回结构保持：`themes`（含 `method_names`、`missing_methods`）、`methods`（含 `baseline`、`used_by`）、`strength_labels`、`coverage`（`total_themes`、`implemented_themes`、`planned_themes`、`total_methods`、`uncovered_methods`、`baseline_methods`、`method_chain`、`broken_refs`、`implemented_ids`、`planned_ids`）、`sources`。`uncovered_methods` 不含基线方法；`method_chain` 为基线方法按 `stage` 排序的结果。
- 新增机器可读 schema：`analysis-themes.schema.json`、`analysis-methods.schema.json`（见 [14-schemas.md](14-schemas.md)）。
- 校验语义：`id` 唯一、`status ∈ {implemented, planned}`、主题 `methods` 引用的方法必须存在、`schema_version` 受支持；`stage` 为正整数，`baseline` 为布尔值（均可选）。

### 3.3 模板示例：经营异动归因（基于 mock 数据）

仓库模板 `analysis-themes.yml` 带一个可直接运行的示例主题 `theme.operating-movement-attribution`（T1 经营异动归因，`status: implemented`），用 `mock-data/` 的两套合成数据验收：

| 项 | 内容 |
|---|---|
| 主题 | `theme.operating-movement-attribution` / T1 / 经营异动归因 |
| 场景 | 经营指标（收入、毛利率）相对基期超出阈值时，沿维度树逐层下钻，给出带数字的归因与动作建议 |
| 引用方法 | `method.problem-decomposition` → `method.metric-design` → `method.threshold-detection` → `method.attribution`（4 步基线链） |
| 指标 | `metric.net_revenue`、`metric.net_cost`、`metric.service_qty`（retail 用 `metric.units_sold` 替代 service_qty，见主题 notes） |
| 维度 | 模板列 acme 的 13 个维度（region / business_line / client / product / site_type / site / network / city_type / citypair / carlevel / l1 / l3 / agreement）；retail 用自己的 7 个维度 |
| 产物 | `result.json`、`report.md`、只读 `movement-page` |

配套 mock 数据（`mock-data/profiles/acme.yml`、`mock-data/profiles/retail.yml`、`mock-data/golden/*.movement.json`）的验收数字：

| 租户 | 锚点 / 基期 | 收入 | 毛利率 | 维度 / 契约 | 单元数 |
|---|---|---|---|---|---|
| `acme` | 2026-10 / 2026-09 | 26,549,594.20 USD（2,654.96 万$），环比 +10.27% | 16.74%，+1.03pp | 13 维度 / 3 契约（net_revenue、net_cost、service_qty） | 32 leaf、7 类异动标签、闭合残差 0 |
| `retail` | 2026-10 / 2026-09 | 4,274,417 CNY，环比 +2.06% | 33.10%，+6.44pp | 7 维度 / 3 契约（net_revenue、net_cost、units_sold） | 26 leaf、闭合残差 0 |

- 模板方法目录同时预置 4 步通用方法链（均 `baseline: true`、`stage` 1~4），示例主题引用全部 4 个方法；主题可改写或删除，删掉示例主题后 4 个基线方法仍不计入 `coverage.uncovered_methods`。
- 方法链在控制台「分析主题」页签顶部以横幅展示（阶段顺序拼接），方法条目带「阶段 N」「基线方法」标记。
- 租户若要换成自己的业务场景，按 [17-knowledge-write.md](17-knowledge-write.md) 提报 `analysis-theme` / `analysis-method` 草稿并人工确认，不改模板本身。

## 4. 每日任务与产物

`runModuleNow` 对 `themes` 按租户运行 `auditThemes`（实现为 `runThemesAudit({ tenantRoot, now, tenant })`）：

1. 读取该租户主题/方法目录并校验引用完整性；
2. 计算覆盖缺口（规划中主题、未被引用的非基线方法、断链引用），并记录基线方法链（`baseline_methods` / `method_chain`）；
3. 写出最近一次快照与当日报告；
4. 记一条 `instance/runs/<run_id>.json`（`module: "themes"`，`trigger: schedule | manual | entry-tool | tool | review-rerun`）。

| 产物 | 内容 |
|---|---|
| `instance/themes/<tenant>.json` | 最近一次目录审计快照：`schema_version`、`tenant`、`generated_at`、`themes`、`implemented_themes`、`planned_themes`、`methods`、`uncovered_methods`、`baseline_methods`、`method_chain`、`broken_refs`、`sources` |
| `instance/reports/themes/<tenant>-<date>.md` | 每日目录摘要：概览、主题清单与状态、方法清单与被引用情况、覆盖缺口 |

- 运行记录 `summary.tenants[]` 字段：`tenant`、`themes`、`implemented_themes`、`planned_themes`、`methods`、`baseline_methods`、`uncovered_methods`、`broken_refs`；`outputs` 为上述两个文件。
- 调度 `08:15` 的依赖关系：`review`（08:00）不包含 `themes`，复核必查清单仍为 `data / analyst / governance / knowledge` 四项；`rsi`（08:30）在 `themes` 之后读取最新目录与快照。
- 并发保护沿用「同实例同模块同时只允许一个运行」（运行中再触发返回 `module-running`）。

## 5. 写入协议与草稿归属

- 草稿仍存放在 `<tenant>/pending/<draft_id>.json`，格式与冲突检测沿用 [17-knowledge-write.md](17-knowledge-write.md)，不另造草稿区。
- 草稿 `kind` 归属：

| kind | 归属模块 | 确认后合并到 |
|---|---|---|
| `analysis-theme` | `themes` | `knowledge/themes/analysis-themes.yml` 的 `themes` 列表（按 `id` 命中替换，否则追加） |
| `analysis-method` | `themes` | `knowledge/themes/analysis-methods.yml` 的 `methods` 列表（按 `id` 命中替换，否则追加） |
| `metric-contract` / `entity` / `business-rule` / `movement-profile` / `glossary` | `knowledge` | 既有知识文件 |

- 归属校验：`themes` 的确认入口只接受 `analysis-theme` / `analysis-method`，其余 kind 返回 `wrong-draft-kind`；`knowledge` 的确认入口拒绝这两种 kind（同样返回 `wrong-draft-kind`，提示走 `/api/themes/...`）。
- 门禁：主题/方法草稿的提报与确认在 `themes` 停用时返回 `module-disabled`（409）；`knowledge` 停用不影响主题/方法草稿。
- 列表过滤：`tools-knowledge` 的 `list_pending_drafts` 与知识库 API 只返回非主题类草稿；`tools-themes` 的 `list_theme_drafts` 与主题 API 只返回主题/方法草稿。
- 串行：确认仍在租户级写锁内完成「读现状 → 冲突检测 → 写临时文件 → rename → 写历史 → 记审计」；主题/方法确认写入 `knowledge/.history/`（与知识文件历史同规则）。
- 确认后重新计算 `used_by`、`missing_methods` 与 `coverage`，不保留旧缓存。

## 6. 核心服务与 API

### 6.1 服务（`@finance-agent/core`）

- 保留并导出：`listAnalysisThemes`、`listAnalysisMethods`、`loadAnalysisCatalog`；
- 新增：`runThemesAudit`（供 `modules.js` 与工具/API 调用）、`listThemeReports`（读取 `instance/reports/themes/`）、`getThemeSnapshot`（读取 `instance/themes/<tenant>.json`）；
- `loadAnalysisCatalog` 读取路径保持 `knowledge/themes/` 不变。

### 6.2 控制台 API

| 方法与路径 | 作用 |
|---|---|
| `GET /finance-agent/api/themes?tenant=` | 返回 `{ ok, tenant, module_enabled, themes, methods, strength_labels, coverage, drafts, summary, reports }`；`drafts` 仅含主题/方法待确认草稿，`summary` 为最近一次 `instance/themes/<tenant>.json`，`reports` 为每日目录报告列表 |
| `POST /finance-agent/api/themes/drafts/<draftId>/confirm` | `{ tenant, decision: confirm\|reject }` 确认/拒绝主题或方法草稿；`themes` 停用时 409，非主题类 kind 返回 400 `wrong-draft-kind` |
| `GET /finance-agent/api/knowledge?tenant=` | **移除** `themes / methods / theme_coverage / catalog_sources`；草稿列表只返回非主题类 |
| `POST /finance-agent/api/knowledge/drafts/<draftId>/confirm` | 拒绝 `analysis-theme` / `analysis-method`（400 `wrong-draft-kind`）；其余不变 |

`/finance-agent/api/modules/<id>/toggle|run` 对 `themes` 直接复用现有路由，无需新增。

## 7. 控制台（`@finance-agent/console`）

- 页签调整为六个：**Agent 模块 / 工作日志 / 知识库 / 分析主题 / 需求与 RSI / 治理看板**。
- 新增「分析主题」页签：
  - 主题面板：主题代码/名称、状态（已落地/规划中）、场景、引用方法、缺失方法提示；
  - 方法面板：方法代码/名称、阶段（`stage`）、基线标记（`baseline`）、intent、被哪些主题引用（非基线且未被引用时高亮）；
  - 待确认主题/方法草稿：展示来源与内容，确认/拒绝（`themes` 停用时禁用并显示停用横幅）；
  - 顶部横幅展示基线方法链（按 `stage` 排序），覆盖缺口不含基线方法；下方为最近快照与每日报告。
- 「知识库」页签移除「分析主题」「分析方法」面板，且只保留三块业务内容：业务实体定义（含待确认实体草稿）、业务实体关系（含待确认关系草稿）、知识图谱整理日志；不展示知识文件列表、Golden Truth、每日知识摘要。
- 模块页签显示 7 个模块卡片；`MODULE_META.themes = { short: '主题', hue: '#e879f9', icon: 'layers' }`（英文 short: `Themes`）。
- 中英文：新页签、面板、空状态、按钮均进 `EN` 字典（如「分析主题」→ `Analysis themes`、「主题与方法」→ `Themes & methods`）；侧边栏与模块名沿用 locale 绑定。

## 8. 对既有模块的影响

| 模块 | 变更 |
|---|---|
| `knowledge` | 移除主题/方法相关职责，收敛为实体图谱整理：`knowledge-organizer.js` 改为输出知识图谱整理日志（实体/关系/冲突/待确认），不再输出主题/方法/覆盖缺口；`summary` 移除 `analysis_themes / implemented_themes / planned_themes / analysis_methods / uncovered_methods`，改为实体/关系统计；`tools-knowledge` 的 `propose_knowledge_draft` 枚举去掉 `analysis-theme` / `analysis-method` 并加入 `entity-relationship`，移除 `list_analysis_themes` / `list_analysis_methods`，新增 `list_entities` / `list_entity_relationships`；`list_pending_drafts` 过滤主题类草稿；`/api/knowledge` 只返回实体、关系、实体/关系草稿、图谱整理日志；模板 `knowledge/README.md` 移除主题目录行并补充 `entities/relationships.yml` |
| `rsi` | 不变（只读 `knowledge/themes/` 目录，路径不变）；`theme-gap` / `method-gap` / `catalog-broken-ref` 建议逻辑不变 |
| `analyst` | 不变（不直接读取主题目录） |
| `governance` | 不变（治理看板不依赖主题目录） |
| `review` | 必查清单仍为 data / analyst / governance / knowledge；`themes` 08:15 独立运行，不纳入 08:00 复核 |
| 统一入口 | `finance_dispatch` 枚举加入 `themes`；`finance_run_module` 可运行 `themes` |
| bundle | `preset-finance-themes`（order 26）+ 依赖 `@finance-agent/tools-themes`；描述由六个 preset 改为七个 |
| 仓库检查 | `tools/check_repo.py` 的 preset 元组加入 `preset-finance-themes / finance-themes / @finance-agent/tools-themes`；工具互斥集合加入 `tools-themes` |

## 9. 迁移

- 目录文件位置不变，现有租户（如 `acme` / `retail`）无需迁移数据；`knowledge/themes/movement-analysis/` 保持不动。
- 现有租户若缺少主题/方法文件，由加载器回退模板并在 `sources` 标注来源；新租户由 `initTenant` 从 `templates/tenant/knowledge/themes/` 复制。
- 文档与技能同步：`skills/finance-knowledge/SKILL.md` 移除主题目录维护说明（可保留只读路径指引）；主题/方法维护说明改由 `themes` 模块工具与文档承载。

## 10. 验收

- `node tests/instance.mjs`：
  - 实例注册表默认 7 个模块，`themes` 默认启用、调度 08:15；
  - `knowledge` 每日运行产出知识图谱整理日志（实体定义/实体关系/冲突/待确认），`/api/knowledge` 只返回 `entities`、`relationships`、`graph_logs` 与实体/关系草稿；
  - 每日运行包含 `themes`，产出 `instance/themes/<tenant>.json` 与 `instance/reports/themes/<tenant>-<date>.md`，运行记录 `module: "themes"`；
  - 停用 `themes`：审计/手动运行/入口分派/主题草稿确认均被拒绝（`module-disabled`），但 `loadAnalysisCatalog` 与 `rsi` 读取目录仍可用；
  - `GET /api/themes` 返回主题/方法/覆盖/草稿/快照/报告；`/api/knowledge` 不再返回主题字段；
  - 主题/方法草稿确认写入 `knowledge/themes/analysis-*.yml`，错误入口返回 `wrong-draft-kind`；模板自带 4 步基线方法链与 1 个 mock 示例主题，`uncovered_methods` 为空（基线不计缺口）；
  - 知识摘要不再含分析主题/分析方法段落。
- `npm run verify` 全绿：scan 0 命中、validate、check_repo（7 个 preset、7 个工具包互斥）、core、governance、connectors、plugin-smoke、instance、e2e、perf。
- 线上实例：`overview` 显示 7 个模块；控制台出现「分析主题」页签且中英文切换正常；`/api/themes` 返回模板目录（1 个 mock 示例主题、4 步基线方法链、`uncovered_methods` 为空）并显示通用方法链；控制台「知识库」页签只展示业务实体定义、业务实体关系与知识图谱整理日志。

## 11. 实施清单（代码阶段）

1. `packages/core/lib/analysis-themes.js` 增加 `runThemesAudit` / 报告与快照函数（读取路径保持 `knowledge/themes/`）；`knowledge-organizer.js` 改为知识图谱整理日志；`knowledge-write.js` 归属与确认门禁、新增 `entity-relationship` kind 与 `relationships.yml` 目标；新增实体图谱读取（`entities/*.yml` + `entities/relationships.yml`）；`instance.js` 增加 `themes` 模块；`modules.js` 增加 `themes` 运行器；`index.js` 服务与工具描述；`console-api.js` 新增 `/api/themes` 并收窄 `/api/knowledge` 为实体/关系/图谱日志；schema 新增 `analysis-themes.schema.json`、`analysis-methods.schema.json`、`entity-relationship.schema.json`；`rsi.js` 无需改路径。
2. 新包 `packages/tools-themes/`（`package.json`、`lib/index.js`、`locale/{zh,en}.json`、`icon.svg`、`README.md`、`docs/DETAIL.md`）。
3. `packages/bundle/cordis.patch.yml` 增加 `preset-finance-themes`；`packages/bundle/package.json` 增加依赖；`tools/check_repo.py` 更新。
4. `packages/console/lib/client.js` 新页签与面板、知识库页签改为实体定义/实体关系/图谱整理日志三块、`MODULE_META.themes`、EN 字典；`packages/console/package.json` 描述同步。
5. `tests/instance.mjs`、`tests/plugin-smoke.mjs`、`tools/validate.py`（schema）更新；文档 03 / 05 / 11 / 13 / 14 / 17 / 19 / 22 与 README、CHANGELOG、各包 README/DETAIL/locale 同步。
