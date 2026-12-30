# 11 · 打包与安装（DSH 整合包）

> 对应 P0 缺口：包拓扑与命名、`cordis.patch.yml` 实例、插件依赖与降级、包内资源与数据目录定位。
> 运行时事实以 DSH 当前实现为准（bundle 由 `dsh.bundle.patch` 声明；profile 通过 `dsh.profile.bundles` 选中 bundle）。

## 1. 包拓扑与命名

一个可安装入口 + 按 plane 拆分的插件包 + 可选集成包：

```
@finance-agent/bundle          ← 唯一安装入口（DSH bundle，声明 dsh.bundle.patch）
  ├─ @finance-agent/core        ← L1 host 服务：租户/知识/凭据/只读闸/审计 + skill provider
  ├─ @finance-agent/console     ← 侧边栏「财务工作台」client 插件
  ├─ @finance-agent/tools-analyst    ← L2 分析泳道（finance-analyst）
  ├─ @finance-agent/tools-data       ← L2 数据泳道（finance-data）
  ├─ @finance-agent/tools-governance ← L2 治理泳道（finance-governance）
  ├─ @finance-agent/tools-knowledge  ← L2 知识泳道（finance-knowledge）
  ├─ @finance-agent/tools-review     ← L2 复核泳道（finance-review）
  ├─ @finance-agent/tools-themes     ← L2 主题目录泳道（finance-themes，见 23）
  └─ @finance-agent/tools-rsi        ← L2 RSI 泳道（finance-rsi）

可选外部插件（不在本仓库打包，用户按需单独安装）：
  dsh-plugin-automations · dsh-schedule · dsh-im
```

| 包 | 类型 | 是否声明 `dsh.bundle.patch` | 职责 | 依赖约束 |
|---|---|---|---|---|
| `@finance-agent/bundle` | DSH bundle | 是 | 唯一安装入口；patch 插入 host 行、console 行 + 七个 preset（见 19 / 22） | `dependencies` 指向内部插件包；`peerDependencies` 指向 `@deepseek-ai/dsh-*`（版本范围） |
| `@finance-agent/core` | Cordis 插件包 | 否（由 bundle 挂载） | host 服务、skill provider、路径与凭据解析、控制台 API | peer 仅 `@deepseek-ai/cordis`、`@deepseek-ai/dsh-skill`（版本范围） |
| `@finance-agent/console` | client 插件包 | 否 | 侧边栏「财务工作台」整页面板（六页签） | peer 仅 `@deepseek-ai/cordis` |
| `@finance-agent/tools-analyst` | Cordis 插件包 | 否 | 分析泳道工具集 | peer 仅 `@deepseek-ai/cordis`、`@deepseek-ai/dsh-tools` |
| `@finance-agent/tools-data` | Cordis 插件包 | 否 | 数据泳道工具集 | 同上 |
| `@finance-agent/tools-governance` | Cordis 插件包 | 否 | 治理泳道工具集 | 同上 |
| `@finance-agent/tools-knowledge` | Cordis 插件包 | 否 | 知识泳道工具集 | 同上 |
| `@finance-agent/tools-review` | Cordis 插件包 | 否 | 复核泳道工具集 | 同上 |
| `@finance-agent/tools-themes` | Cordis 插件包 | 否 | 分析主题与方法目录泳道工具集（见 23） | 同上 |
| `@finance-agent/tools-rsi` | Cordis 插件包 | 否 | RSI 泳道工具集 | 同上 |
| 外部集成插件 | 独立 bundle（可选） | 各自声明 | 调度/IM（`dsh-plugin-automations` / `dsh-schedule` / `dsh-im`） | 由用户单独安装；本仓库包不依赖它们 |

**为什么插件包不各自声明 `dsh.bundle`**：DSH 的 bundle 是「patch 层」，插件包是「被 patch 行按包名挂载的 ESM 包」。一个插件包若同时是 bundle，会在安装入口之外被重复选中并插入重复行 id（DSH 启动报 duplicate loader entry id）。规则固定为：

- **bundle 包**必须：`dsh.bundle.patch`、`engines.dsh`（SemVer 范围）、`type: "module"`、`exports`（含 `./locale/*.json`、`./icon`、`./package.json`）、`files`、`license`、`locale/{en,zh}.json`（`meta.title/description/detail`）、`icon.svg`、`docs/DETAIL.md`、`README.md`。
- **插件包**必须：`engines.dsh`、`peerDependencies`（`@deepseek-ai/*` 一律写版本范围，**禁止 `workspace:`**）、`type: "module"`、`exports`、`files`、`main`/`lib/index.js`、`license`。
- 所有 `peerDependencies` 的 `@deepseek-ai/dsh-*` 用 `>=<current-minor>` 范围；本地开发也不提交 `workspace:`（发布前 `npm pack` 校验会拦）。

版本基线：`engines.dsh: ">=0.2.0"`；`node: ">=22.5"`（默认存储使用内置 `node:sqlite`）。

## 2. `cordis.patch.yml` 实例（`@finance-agent/bundle`）

```yaml
# 安装入口的 patch：一条 host 行、一条 console 行 + 七个 preset 行（下方仅以最早两个 preset 为例，完整清单见 19 / 22 / 23）。
# 只插入自有 composition 需要的行，不做 disabled 减法。
- insert:
    - id: finance-agent-core
      name: '@finance-agent/core'
      config:
        # 租户数据根目录：默认 $DSH_HOME/finance-agent；显式配置优先
        tenantRoot: !!js dshHomePath('finance-agent')
        # 资源（skills/templates/schemas）由插件用 import.meta.url 从包内解析，不配置
        knowledgeReadOnly: true

    - id: preset-finance-analyst
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: finance-analyst
        name: Finance analyst
        description: 财务分析 Agent（A 平面）：读知识平面、拆需求、下派指标请求、出报告/看板。
        order: 20
        plugins:
          - id: persona
            name: '@deepseek-ai/dsh-persona'
            config:
              prefix: |-
                你是财务分析 Agent（A 平面）。先读指标契约与业务规则，不确定必提问，结论必标强度。
          - id: tool-skill
            name: '@deepseek-ai/dsh-tool-skill'
          - id: tools-analyst
            name: '@finance-agent/tools-analyst'
          - id: tool-ask-user
            name: '@deepseek-ai/dsh-tool-ask-user'
          - id: compaction
            name: cordis:group
            group: true
            isolate:
              compaction: true
            config:
              - id: compaction-basic
                name: '@deepseek-ai/dsh-compaction-basic'
              - id: command-compact
                name: '@deepseek-ai/dsh-command-compact'

    - id: preset-finance-data
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: finance-data
        name: Finance data
        description: 数据 Agent（D 平面）：管道、质量门、血缘、Golden Truth 登记。
        order: 21
        plugins:
          - id: persona
            name: '@deepseek-ai/dsh-persona'
            config:
              prefix: |-
                你是数据 Agent（D 平面）。日常运行走确定性管道，不依赖 LLM 即兴推理；
                质量门失败必须输出哪一项、期望值、实际值、建议动作。
          - id: tools-data
            name: '@finance-agent/tools-data'
          - id: compaction
            name: cordis:group
            group: true
            isolate:
              compaction: true
            config:
              - id: compaction-basic
                name: '@deepseek-ai/dsh-compaction-basic'
              - id: command-compact
                name: '@deepseek-ai/dsh-command-compact'
```

### 2.1 插件依赖关系与降级

| 能力 | 依赖 | 是否核心 | 未安装时行为 |
|---|---|---|---|
| preset / 工具 / 知识读取 | DSH 自带（`dsh-agent-preset`、`dsh-tool-skill`、`dsh-persona`、`dsh-compaction-*`、`dsh-tool-ask-user`） | 是 | 不可降级：缺少则 preset 激活失败（安装时 `engines.dsh` / peer 检查拦住） |
| 定时投递 / 掉线恢复 | `dsh-plugin-automations`（`host_interrupted`/`when_idle`） | 否 | 用户未安装该 bundle 时 core 用 `ctx.get('automations')` 探测为 `undefined`，只提供手动触发，日志提示「未安装 automations，定时刷新不可用」 |
| 通用定时投递 | `dsh-schedule` | 否 | 同上；缺失时不注册定时任务，不影响管道手动执行 |
| IM 交互面（飞书等） | `dsh-im` / `@xmanrui/dsh-im` | 否 | 缺失时只读页与 CLI 工具可用，IM 命令/卡片不可用；不报错，返回明确的不可用原因 |
| 只读页 | `@deepseek-ai/dsh-host-webserver`（web profile 自带） | 否 | 缺失时不注册路由；报告仍可通过工具输出 |

**集成能力不打包进本仓库**：`dsh-plugin-automations` / `dsh-schedule` / `dsh-im` 各自是独立 bundle，各自带 patch 行（例如 `scheduled-tasks` 由 `dsh-plugin-automations` 自己的 patch 插入）。本仓库的 bundle 不插入它们的行，也不把它们写进 `dependencies` / `peerDependencies`，因此：

- 只装 `@finance-agent/bundle` = 完整可用（手动触发 + 工具 + 只读页）；
- 需要无人值守或 IM 时，用户另行安装对应 bundle；core 在调用点探测服务并降级。

core 的降级规则：**可选服务一律不写进 `inject`**，在调用点用 `ctx.get('<service>')` 探测；探测失败返回结构化降级结果（`{ ok: false, reason: 'service-unavailable', service }`），不抛未捕获异常。

## 3. 包内资源与数据目录定位

### 3.1 包内资源（随 npm 包分发）

所有包内资源**不得**按仓库相对路径或 `process.cwd()` 解析，统一用 `import.meta.url`：

```js
// packages/core/lib/paths.js
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

export const packageDir = fileURLToPath(new URL('../', import.meta.url))
export const resourcePath = (...parts) => join(packageDir, ...parts)
// skills/  templates/  schemas/  locale/  docs/
```

| 资源 | 位置 | 解析方式 |
|---|---|---|
| skills | `@finance-agent/core/skills/<name>/SKILL.md` | core 插件注册 skill provider，`assetRoot` 默认 `resourcePath('skills')` |
| templates | `@finance-agent/core/templates/` | `resourcePath('templates', ...)` |
| schemas | `@finance-agent/core/schemas/*.schema.json` | `resourcePath('schemas', ...)`；validator 从包导出 `@finance-agent/core/schemas/*` 读取 |
| locale / icon / DETAIL | 各 bundle 包根目录 | `exports` 暴露 `./locale/*.json`、`./icon`；DSH 只读取 `files` 内文件 |

### 3.2 租户数据目录（运行时）

| 规则 | 说明 |
|---|---|
| 根目录解析顺序 | `config.tenantRoot`（patch 传入）→ `DSH_FINANCE_AGENT_HOME` → `$DSH_HOME/finance-agent` → `~/.dsh/finance-agent` |
| 租户 id | `^[a-z0-9][a-z0-9-]{0,62}$`；禁止 `/`、`..`、空串 |
| 目录布局 | `<root>/tenants/<tenantId>/{manifest.yml,knowledge/,store.sqlite,runs/,artifacts/,pending/,feedback.jsonl}` |
| 路径逃逸 | 所有 `tenantPath()` 经 `path.resolve` + `path.relative` 校验必须落在租户目录内，越界抛 `PathEscapeError` |
| 首次初始化 | 首次访问租户时按 `manifest.yml` 初始化（幂等）；`initTenant` 可从模板 `templates/tenant/` 复制知识骨架 |
| 与仓库隔离 | 仓库只放包与模板；租户数据不进仓库（`.gitignore` 排除 `*.sqlite`、`tenants/`） |

## 4. 安装 / 升级 / 卸载

### 4.1 安装（推荐路径）

1. **DSH Web UI**：Plugins → Add plugin → 输入 `@finance-agent/bundle`（或本地目录）→ 确认安装。`plugin_manager install_bundle` 会完成依赖安装与 `dsh.profile.bundles` 选中。
2. **CLI 等价路径**：

   ```sh
   dsh plugin --profile finance add @finance-agent/bundle
   ```

   `dsh plugin add` 只转发 `pnpm add`；随后需要把 `@finance-agent/bundle` 加进该 profile 的 `package.json`：

   ```json
   { "dsh": { "profile": { "bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "@finance-agent/bundle"] } } }
   ```

   或直接 `dsh --profile finance --dump-config` 验证 patch 行已合并。

### 4.2 升级与兼容

- 兼容性由 `engines.dsh` 决定；不满足时 DSH 在安装/激活前拒绝（可用 version exemption 显式豁免，但风险自负）。
- 升级后先 `dsh --profile <name> --dump-config` 检查行 id 未冲突；`schema_version` 不兼容升级按 [13-storage.md](13-storage.md) §5 处理。

### 4.3 卸载与数据保留

- 卸载 bundle 只移除包与 patch 行；租户数据目录默认保留（`<root>/tenants/`），不自动删除。
- 卸载清理命令（显式执行，带确认）：`node packages/core/tools/clean.mjs --tenant <id>`（见 [19-presets-tenant-ops.md](19-presets-tenant-ops.md) §6）。

## 5. 仓库文件树（Step 0 任务书落地）

```
finance-agent/
├── LICENSE  CONTRIBUTING.md  SECURITY.md  CHANGELOG.md  README.md
├── package.json                       # workspace 脚本：validate / scan / test
├── .github/workflows/ci.yml
├── docs/                              # 01~21 + adr/
├── mock-data/                         # 合成数据 + profile/契约 + 生成脚本
├── packages/
│   ├── bundle/                        # @finance-agent/bundle（唯一安装入口）
│   │   ├── package.json  cordis.patch.yml
│   │   ├── locale/{en,zh}.json  icon.svg  docs/DETAIL.md  README.md
│   ├── core/                          # @finance-agent/core（L1 host 插件 + 资源）
│   │   ├── package.json  lib/{index,paths,tenant,credentials,readonly,knowledge}.js
│   │   ├── skills/finance-knowledge/SKILL.md
│   │   ├── templates/tenant/…
│   │   ├── schemas/*.schema.json
│   │   └── locale/{en,zh}.json  icon.svg  docs/DETAIL.md  README.md
│   ├── console/                       # @finance-agent/console（侧边栏工作台 client 插件）
│   ├── tools-analyst/                 # @finance-agent/tools-analyst
│   ├── tools-data/                    # @finance-agent/tools-data
│   ├── tools-governance/              # @finance-agent/tools-governance
│   ├── tools-knowledge/               # @finance-agent/tools-knowledge
│   ├── tools-review/                  # @finance-agent/tools-review
│   ├── tools-themes/                  # @finance-agent/tools-themes（分析主题与方法目录，见 23）
│   └── tools-rsi/                     # @finance-agent/tools-rsi
└── tools/
    ├── validate.py                    # 机器可读 schema 校验器
    ├── scan_leaks.py                  # 脱敏残留扫描
    └── check_repo.py                  # 包清单/本地化/patch/mock-data 断言
```
