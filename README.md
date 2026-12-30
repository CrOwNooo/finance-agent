# Finance Agent · 财务数据与分析 Agent 平台

[![CI](https://github.com/CrOwNooo/finance-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/CrOwNooo/finance-agent/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> Open-source DSH bundle for finance data and analysis: turn messy external data into a trusted Golden Truth and metric tables, maintained by a deterministic data lane and queried by an analysis agent sharing one business knowledge plane.

## Quickstart

```sh
# 0. 获取源码
git clone https://github.com/CrOwNooo/finance-agent.git && cd finance-agent
# 1. 安装 bundle：包尚未发布到 npm，按 docs/10 §2 把 packages/bundle 链接进 DSH profile
#    （发布后可用：dsh plugin --profile finance add @finance-agent/bundle）
# 2. 初始化合成租户
node packages/core/tools/init-tenant.mjs --tenant acme
# 3. 导入 mock-data（虚构字段与分类，见 mock-data/README.md）
node packages/core/tools/import-mock.mjs --tenant acme \
  --source mock-data/acme/settle_detail.csv \
  --profile mock-data/profiles/acme.yml \
  --contracts mock-data/acme/metric-contracts.yml
# 4. 跑管道 + 移动分析 + 生成报告/只读页（也可一步：bootstrap-tenant.mjs --demo all）
node packages/core/tools/run-pipeline.mjs --tenant acme --pipeline movement_cube
node packages/core/tools/run-movement.mjs --tenant acme
# 5. 校验与测试
npm run verify
```

完整步骤、CLI 等价路径与排错见 [docs/10-getting-started.md](docs/10-getting-started.md)。仓库地址：[github.com/CrOwNooo/finance-agent](https://github.com/CrOwNooo/finance-agent)；问题与建议走 [Issues](https://github.com/CrOwNooo/finance-agent/issues)。

## 它做什么

- **A 需求平面**（分析 Agent）：接需求、拆解、下派、出报告 / 看板；三种请求级模式 analysis / adhoc / fileops。
- **B 知识平面**（独立文件资产，全员共享）：指标契约、实体图谱、业务规则、影响面。
- **D 数据平面**（Data Agent，独立无人值守）：抽取 → 清洗 → Golden Truth → 质量门 → 指标表 → 血缘。
- **C 治理平面**：质量门 + 定期审计会话；反馈回流（意见 → 归类 → 工单/需求 → 回告）。
- **G 租户装配**：凭据 → 数据源 → 表清单 → 契约 → 实体 → 主题 → 首批指标表 → 验收。

## 支持矩阵

| 项 | 支持 |
|---|---|
| DSH | `>= 0.2.0`（`engines.dsh`） |
| Node.js | `>= 22.5`（内置 `node:sqlite`） |
| 核心依赖 | 零第三方运行时依赖 |
| 可选集成 | `dsh-plugin-automations`、`dsh-schedule`、`dsh-im`（缺失时结构化降级） |
| 首批连接器 | 文件 CSV/Excel、SQLite 方言、通用 HTTP JSON（详见 docs/15） |
| 语言 | 文档中文优先；包元数据中英双语 |

## 当前状态（Roadmap）

| 阶段 | 内容 | 状态 |
|---|---|---|
| 开源骨架 | 包拓扑、bundle patch、路径/安全闸/知识读取、schema 与校验器、脱敏 mock-data | **已实现** |
| Step 2–3 | 管道执行器、连接器（CSV/SQLite/HTTP）、质量门、Golden Truth/cube 物化 | **已实现** |
| Step 4 | 移动分析内核、报告/看板、极简只读页、scope 重算 | **已实现** |
| Step 5 | 知识写入协议、实体归一、反馈状态机、成本未配价 | **已实现**（定时审计/整理会话待补） |
| Step 6 | 租户一键装配（`bootstrap-tenant.mjs`） | **已实现**（Mock/文件源） |

最小可开源闭环定义见 [docs/21-release.md](docs/21-release.md) §4。

## FAQ

**为什么装 `@finance-agent/bundle` 就够了？**
它是唯一安装入口，patch 插入 host 服务行、侧边栏「财务工作台」与七个 Agent preset（含主题目录维护与自我强化 RSI）；其余包是它的依赖插件包。

**没装 automations / schedule / im 会报错吗？**
不会。这些是可选外部插件，core 在调用点探测并返回 `service-unavailable` 降级结果。

**数据存在哪里？**
租户目录默认 `$DSH_HOME/finance-agent/tenants/<tenantId>/`；知识平面是 YAML 文件，运行态在 `store.sqlite`。详见 docs/13。

**怎么确认没有真实生产数据残留？**
`python3 tools/scan_leaks.py` 必须 0 命中；CI 强制执行。

**许可证？**
MIT，见 [LICENSE](LICENSE)。

## 文档索引

| # | 文档 | 内容 |
|---|---|---|
| 01 | [docs/01-product.md](docs/01-product.md) | 产品定位、四条原则、五个平面、非目标、成功判据 |
| 02 | [docs/02-requirements.md](docs/02-requirements.md) | 需求清单（R-DATA / R-ANALY / R-MOVE / R-KNOW / R-GOV / R-UI / R-TENANT / R-CONST / R-PKG / R-SEC / R-OPS / R-I18N） |
| 03 | [docs/03-architecture.md](docs/03-architecture.md) | 五平面架构、两条泳道、一个请求的一生 |
| 04 | [docs/04-data-agent.md](docs/04-data-agent.md) | Data Agent：数据源、Golden Truth、清洗、指标表、物化与新鲜度、编排 |
| 05 | [docs/05-knowledge-plane.md](docs/05-knowledge-plane.md) | 知识平面：读写分离、写入安全 |
| 06 | [docs/06-governance.md](docs/06-governance.md) | 治理平面：Review 双层、反馈回流 |
| 07 | [docs/07-runtime-dsh.md](docs/07-runtime-dsh.md) | 运行时（DSH）：能力映射、装配原则、开源包落地 |
| 08 | [docs/08-roadmap.md](docs/08-roadmap.md) | 演进路线（Step 0 → 6） |
| 09 | [docs/09-movement-analysis.md](docs/09-movement-analysis.md) | 财务移动分析：通用内核 + 租户 profile |
| 10 | [docs/10-getting-started.md](docs/10-getting-started.md) | Quickstart：安装 → 初始化 → 导入 → 跑通 |
| 11 | [docs/11-packaging.md](docs/11-packaging.md) | 包拓扑、patch 实例、依赖降级、资源/数据路径 |
| 12 | [docs/12-security.md](docs/12-security.md) | 安全规格：只读双闸、凭据、注入边界、脱敏、路径、审计 |
| 13 | [docs/13-storage.md](docs/13-storage.md) | 存储格式与租户目录布局、并发、迁移、备份/GC |
| 14 | [docs/14-schemas.md](docs/14-schemas.md) | 机器可读 schema、校验器、报错规范、版本升级策略 |
| 15 | [docs/15-pipeline-connectors.md](docs/15-pipeline-connectors.md) | 连接器 SPI、首批矩阵、管道执行语义 |
| 16 | [docs/16-quality-gates.md](docs/16-quality-gates.md) | 质量门规则 DSL、冷启动、放行流转、告警 |
| 17 | [docs/17-knowledge-write.md](docs/17-knowledge-write.md) | 知识平面写入协议、冲突检测、实体归一、并发串行 |
| 18 | [docs/18-governance-state.md](docs/18-governance-state.md) | Review/反馈状态机、工单、通知、审计会话 |
| 19 | [docs/19-presets-tenant-ops.md](docs/19-presets-tenant-ops.md) | preset 声明、ctx 边界、只读页、多租户、成本与可观测 |
| 20 | [docs/20-testing.md](docs/20-testing.md) | 测试分层、黄金期望、契约测试、e2e smoke、CI |
| 21 | [docs/21-release.md](docs/21-release.md) | 插件市场发布、双语、README 形态、开源 MVP 切片 |
| 22 | [docs/22-multi-agent-instance.md](docs/22-multi-agent-instance.md) | 多 Agent 实例：七个模块、RSI 需求记录与自我强化、每日任务、开关语义、工作台与 API |
| 23 | [docs/23-analysis-themes-module.md](docs/23-analysis-themes-module.md) | 分析主题与方法模块（themes）：独立模块、目录审计、草稿归属、工具包、API 与控制台页签；4 步通用方法链与 mock 数据示例主题 |
| 99 | [docs/99-background-lessons.md](docs/99-background-lessons.md) | 背景与经验来源 |
| ADR | [docs/adr/](docs/adr/) | 0001 管道引擎 · 0002 契约与主题 · 0003 实体存储 · 0004 存储格式 |

## 约定

- 文档语言：中文；文件名用英文短横线
- 需求编号稳定（R-*），引用时写编号不写标题
- 口径冲突时：以 `01-product.md` 的原则与 `02-requirements.md` 的编号为准
- 安全与发布纪律：`npm run verify` 全绿才可发布；脱敏扫描 0 命中
