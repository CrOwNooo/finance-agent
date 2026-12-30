# 10 · Quickstart（开源后第一页）

> 目标：从零到「装上一个 bundle → 初始化合成租户 → 导入 mock-data → 跑通第一条管道 / 第一份移动分析报告」。
> 状态：本页命令全部可执行（`npm run verify` 会跑通 acme 与 retail 两个租户的 e2e）。

## 1. 前置条件

| 项 | 要求 |
|---|---|
| DSH | `>= 0.2.0`（`dsh --version`） |
| Node.js | `>= 22.5`（默认存储使用内置 `node:sqlite`） |
| 平台 | Linux / macOS / Windows（WSL 亦可） |
| 外部依赖 | 核心路径零外部依赖；可选外部插件：`dsh-plugin-automations`、`dsh-schedule`、`dsh-im`（缺失时结构化降级） |

## 2. 安装 bundle

> 仓库目前尚未把各包发布到 npm；从 GitHub 源码使用时，请按本节末尾的本地目录方式把 `packages/bundle` 链接进 profile（`dsh.profile.bundles` 仍需包含 `@finance-agent/bundle`）。发布到 npm 后可直接用下面的 Web UI / CLI 安装。

**Web UI（推荐）**：Plugins → Add plugin → 输入 `@finance-agent/bundle` → 确认安装。
DSH 会安装依赖并把 bundle 加入当前 profile 的 `dsh.profile.bundles`。

**CLI 等价路径**：

```sh
dsh plugin --profile finance add @finance-agent/bundle
```

然后把 `@finance-agent/bundle` 加进 profile 的 `package.json`：

```json
{ "dsh": { "profile": { "bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "@finance-agent/bundle"] } } }
```

验证装配（应能看到 `finance-agent-core`、`finance-agent-console`、`preset-finance-analyst`、`preset-finance-data`、`preset-finance-governance`、`preset-finance-knowledge`、`preset-finance-review` 行）：

```sh
dsh --profile finance --dump-config
```

包与 patch 在本仓库 `packages/` 中；本地开发可直接把 `packages/bundle` 作为目录安装。

## 3. 初始化合成租户

租户数据根目录默认 `$DSH_HOME/finance-agent`（可由 patch 的 `tenantRoot` 覆盖）。首次初始化：

```sh
node packages/core/tools/init-tenant.mjs --tenant acme
```

生成：

```
$DSH_HOME/finance-agent/tenants/acme/
├── manifest.yml            # 租户元数据、schema_version、writeback 白名单
├── knowledge/              # 知识平面（指标契约 / 实体与关系 / 规则 / 主题 profile；themes/ 下含模板主题与 4 步方法链）
├── store.sqlite            # 默认存储（运行登记 / 血缘 / 审计 / 物化表）
├── runs/  artifacts/  pending/
```

## 4. 导入 mock-data

仓库自带两个合成租户（`acme` 结算型、`retail` 门店零售型），全部为虚构字段与虚构分类，见 [mock-data/README.md](../mock-data/README.md)。

```sh
python3 mock-data/generate.py                       # 重新生成（确定性 seed）
node packages/core/tools/import-mock.mjs --tenant acme --source mock-data/acme/settle_detail.csv \
  --profile mock-data/profiles/acme.yml --contracts mock-data/acme/metric-contracts.yml
node packages/core/tools/import-mock.mjs --tenant retail --source mock-data/retail/store_sales.csv \
  --profile mock-data/profiles/retail.yml --contracts mock-data/retail/metric-contracts.yml
```

导入器校验 profile 的 `schema_version` 与 `tenant` 后写入租户知识目录（profile、契约）与 Golden Truth 登记（`knowledge/golden-truth.yml`），并把 CSV 放到 `artifacts/raw/`。

## 5. 跑通第一条管道与第一份报告

**一键方式（Step 6）**：`bootstrap-tenant.mjs` 串起「初始化 → 导入 → 管道 → 移动分析」：

```sh
node packages/core/tools/bootstrap-tenant.mjs --demo all
# 或单个租户：--demo acme / --demo retail；自定义租户用 --tenant/--source/--profile/--contracts/--pipeline
```

**分步方式**：

```sh
# acme：结算型（retail 租户对应 --pipeline movement_cube_retail）
node packages/core/tools/run-pipeline.mjs --tenant acme --pipeline movement_cube
node packages/core/tools/run-movement.mjs --tenant acme

# 可选：筛选范围重算（在 cube 层过滤后重跑内核）
node packages/core/tools/run-movement.mjs --tenant acme --scope '{"region":["China"]}'

# 可选：从已有 result.json 重新渲染报告/只读页
node packages/core/tools/render-report.mjs --tenant acme --anchor 2026-10
```

产物（相对租户目录 `$DSH_HOME/finance-agent/tenants/acme/`）：

```
artifacts/movement/acme/2026-10/result.json    # 结构化结果（09 §5.1）
artifacts/movement/acme/2026-10/report.md      # Markdown 报告
artifacts/movement/acme/2026-10/index.html     # 极简只读页
runs/<run_id>.json                             # 运行登记（含质量门结果）
```

验收期望见 `mock-data/sources.yml` 的 `expected`（锚点 `2026-10`、基期 `2026-09`、7 类标签覆盖、守卫与降级、闭合残差 0）；黄金输出在 `mock-data/golden/<tenant>.movement.json`，由 `node tests/e2e.mjs` 断言。

也可以直接在 DSH 会话里用自然语言触发：

```
@finance-analyst 上个月收入为什么掉了？
```

分析 Agent 会先读指标契约与业务规则（经 `finance-knowledge` skill 同步直读），命中已物化指标表走热路径，否则下派给数据 Agent。

## 6. 财务工作台、每日任务与只读页

- 财务工作台：`@finance-agent/console` 在 DSH 侧边栏注册「财务工作台」入口，含四个页签：Agent 模块（开关/调度/立即运行/打开对应 preset 会话）、工作日志、知识库、治理看板。详见 [22-multi-agent-instance.md](22-multi-agent-instance.md)。
- 每日调度：`@finance-agent/core` 在实例内按 `Asia/Shanghai` 依次触发 data 06:00 → analyst 06:30 → governance 07:00 → knowledge 07:30 → review 08:00；开关与时间写在 `$DSH_HOME/finance-agent/instance/agents.yml`，面板切换即时生效。review 发现失败/缺失会自动补跑一次。
- 只读页：core 插件在 `@deepseek-ai/dsh-host-webserver` 可用时注册 `/finance-agent/<tenant>/<theme>` 只读路由，返回该租户最新锚点的 `index.html`；没有 web profile 时直接打开 `artifacts/movement/<tenant>/<anchor>/index.html`。同前缀下 `/finance-agent/api/...` 为工作台 API（见 [19-presets-tenant-ops.md](19-presets-tenant-ops.md) §3）。
- IM：另行安装 `dsh-im`（飞书优先）等外部插件后，经 IM 命令/卡片查看主题与问题拆解。

## 7. 验证与排错

```sh
npm run verify                   # 全部检查 + 单测 + 连接器契约测试 + e2e（含黄金输出对比）
```

分项：`python3 tools/scan_leaks.py`、`python3 tools/validate.py`、`python3 tools/check_repo.py`、
`node tools/test_core.mjs`、`node tests/governance.mjs`、`node tests/connectors.mjs`、
`node tests/plugin-smoke.mjs`、`node tests/instance.mjs`、`node tests/e2e.mjs`、`node tests/perf.mjs`。

| 现象 | 原因 | 处理 |
|---|---|---|
| 启动报 duplicate loader entry id | 同时安装了 `@finance-agent/bundle` 与手写 patch 重复行 | 只保留一个入口；`dsh --profile <name> --dump-config` 查重复 id |
| 启动报 bundle 未激活 | 未把包加入 `dsh.profile.bundles` | 用 Web UI 安装，或按 §2 补 bundles 列表 |
| 版本不兼容 | `engines.dsh` 不满足 | 升级 DSH 或使用兼容版本；不建议豁免 |
| 租户目录找不到 | `tenantRoot` 未配置且 `$DSH_HOME` 不一致 | 显式设置 `tenantRoot` 或 `DSH_HOME` |
| 技能列表没有 `finance-knowledge` | 未安装 bundle / core 行未激活 | 查 `--dump-config` 与插件状态 |
