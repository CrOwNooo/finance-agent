# ADR-0004 · 存储格式与租户目录布局（关闭 OQ-5 与存储相关 OQ-3 扩展）

- 状态：已接受（2026-12-28）
- 相关：[13-storage.md](../13-storage.md)、[12-security.md](../12-security.md)

## 背景

开源包要求零外部依赖可跑，且要回答：Golden Truth / 指标表 / 运行登记 / 血缘 / 审计 / 知识 / 契约 / 实体各存哪、用什么格式、并发怎么写、如何迁移。

## 决策

**两层存储：SQLite 单文件（结构化/运行态）+ YAML 文件（知识平面/可 diff 资产）。**

| 数据 | 存储 | 格式 |
|---|---|---|
| Golden Truth 数据（明细/物化表）、movement cube、指标表 | `store.sqlite` | 表（DDL 见 13） |
| 运行登记、步骤、血缘、审计、成本、反馈工单、实体（超阈值时） | `store.sqlite` | 表 |
| 指标契约、实体图谱、业务规则、主题 profile、Golden Truth 登记册、草稿 | `knowledge/`、`pending/` | YAML / JSON（可 diff） |
| 产物（报告/看板/导出） | `artifacts/` | 文件（按 run_id 版本化） |

- SQLite 使用 Node 内置 `node:sqlite`（Node ≥ 22.5），零第三方依赖；WAL 模式；每租户单写者（进程内队列 + 文件锁 `store.lock`）。
- 租户目录：`<root>/tenants/<tenantId>/{manifest.yml,knowledge/,pending/,store.sqlite,runs/,artifacts/,requests/,feedback.jsonl}`。
- 迁移：`schema_version` 整数 + `migrations` 表；只前进（forward-only），升级前自动备份 `store.sqlite`；不兼容大版本升级走「导出 → 新库 → 导入」并保留旧库只读。
- OQ-5（Golden Truth 存储形态）关闭为：登记册 YAML + 数据在 SQLite；规模大时只替换 SQLite 为同 schema 的数据库，不改变登记册与调用接口。

## 理由

1. 零依赖可跑（内置 sqlite）。
2. 知识平面保持文件资产可 diff；运行态数据需要事务与查询，用 SQLite。
3. 单文件备份/恢复简单，满足可重建与私有化部署。

## 后果

- 需要维护 SQLite schema 迁移脚本与并发写规则。
- 不支持跨租户共享表；多租户通过目录隔离（R-TENANT-02）。
