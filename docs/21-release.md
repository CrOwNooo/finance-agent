# 21 · 开源发布与体验

> 对应 P2 缺口：插件市场发布物、双语、README 形态、开源 MVP 切片。

## 1. 插件市场发布物

DSH 插件索引（format 1）要求与发布流程：

| 项 | 要求 |
|---|---|
| 包状态 | 非私有（`private` 不设为 true 或发布时省略）、`publishConfig.access: public` |
| 声明 | 包声明 `dsh.bundle.patch`；`engines.dsh` 与市场索引 `engines.dsh` 一致 |
| 发布标签 | Git 仓库以 `vX.Y.Z` / `X.Y.Z` / `<name>@X.Y.Z` tag 发布；npm 包按 `name@X.Y.Z` |
| 市场索引 JSON | `format: 1`，含 `title`、`plugins[]`（`name/title/description/icon/author/homepage/repository/metadata.category/metadata.labels/versions[]`） |
| 图标 | `icon.svg`（≤ 256 KiB，包内相对路径，`./icon` 导出）；市场索引用 `icons/<name>.svg` 或 data URL（≤ 32 KiB） |
| 双语标题/描述 | `locale/en.json` 与 `locale/zh.json` 的 `meta.title` / `meta.description`；市场索引的 `title`/`description` 用 `{ "en": ..., "zh": ... }`（对象必须含 `en`） |
| 分类标签 | 索引 `metadata.categories` 声明 `finance` / `data` / `analysis` 等 id；插件 `metadata.category` 引用 |
| 详情文档 | `docs/DETAIL.md`（由 `meta.detail` 指向，≤ 1 MiB，不含 raw HTML） |
| 校验 | 用 DSH 的 `plugin-market-index` 校验器校验索引；发布前 `npm pack --dry-run` 检查 `files` |

示例索引格式见 DSH 文档 `docs/user/guide/plugin-market.md`；包内显示元数据见
`packages/bundle/locale/*.json`。

## 2. 双语策略

- 文档：**中文优先**（当前全部设计文档为中文）；`README.md` 顶部用中英双语一句话说明，并提供英文入口（后续 `README.en.md`）。
- 包内显示元数据：必须同时提供 `locale/en.json` 与 `locale/zh.json`（已提供）。
- 代码标识符、schema 字段、requirement id 用英文；需求文档与说明用中文。
- 对外发布说明：`CHANGELOG.md` 英文，`docs/` 中文。

## 3. README 形态

按 P2 要求，实现启动后 README 采用：Quickstart 置顶 → 架构速览 → 支持矩阵（DSH 版本 / Node 版本 / 外部依赖）→ 示例（截图/GIF，实现后补）→ Roadmap → FAQ → 文档索引。当前 README 已按此结构落地（截图位为占位说明）。

## 4. 开源 MVP 切片

不必等 Step 0–6 全部完成才公开。最小可开源闭环：

```
安装 @finance-agent/bundle
  → init-tenant 生成合成租户
  → import-mock 导入 mock-data
  → 1 条数据管道跑通（movement_cube）
  → 1 份移动分析报告（run_movement + render）
  → 极简只读页
```

| 能力 | 对应步骤 | 当前状态 |
|---|---|---|
| 包骨架 / patch / 路径 / 安全闸 / 知识读取 | Step 0–1 | 已实现（`packages/` + 单测） |
| 管道执行器 + 连接器（CSV/SQLite/HTTP）+ 质量门 + Golden Truth/cube 物化 | Step 2–3 | 已实现（`pipeline.js` / `connectors.js` / `gate.js`），mock 数据跑通 |
| 移动分析内核 + 报告 + 只读页 + scope 重算 | Step 4 | 已实现（`movement.js` / `render.js` / `movement-run.js`），golden 对比通过 |
| 知识写入协议 / 实体归一 / 反馈状态机 / 成本未配价 | Step 5 | 已实现（`knowledge-write.js` / `entities.js` / `feedback.js` / `observability.js`），定时整理者与审计会话待补 |
| 租户装配一键化 | Step 6 | 已提供 `bootstrap-tenant.mjs`（初始化 → 导入 → 管道 → 移动分析，支持 `--demo` 与显式参数）；凭据与数据源发现仍由配置文件声明 |
| 定时刷新 / IM 交互 / UI 面板 | 可选集成 | 未实现（依赖外部插件与后续工作）；只读页已实现 |

**发布门槛**：`npm run verify` 全绿；P0 清单全部勾选；MVP 切片 e2e（`node tests/e2e.mjs`）通过。
