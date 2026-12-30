# 07 · 运行时（DSH 映射）

> 本文以 DeepSeek Harness（DSH）为例给出实现映射。运行时需满足的不变量见 §1；换运行时只需重做 §2 的映射表。

## 1. 运行时不变量（必须满足）

| 不变量 | 为什么需要 |
|---|---|
| 插件是普通服务，可跑纯代码与定时器，**不经过 LLM** | 数据平面主体是确定性管道 |
| 一进程多 composition，每个 agent 只看自己的工具 / 提示 / 技能 | 两条泳道工具集分离 |
| 定时任务跨重启存活，可投递到新会话 | 无人值守产线 |
| 中断 / 休眠 / 重启后任务可续跑 | 掉线恢复 |
| 后台长任务与隔离会话 | 不阻塞主会话；审计与整理用隔离会话 |
| 技能可发现、可分发（文件） | 知识平面全员共享、零延迟读 |
| 配置来自仓库、可重建；热重载可回滚 | 搞干净 |

## 2. DSH 能力映射

| 需要的能力 | DSH 现成能力 | 说明 |
|---|---|---|
| 常驻确定性产线 | Cordis 插件 = Service + `ctx.effect()` | 可跑 timer 与纯 Node 代码，无需 LLM |
| 两条泳道 | `agent-preset-registry` + `agent-preset` | 一进程多 composition，各有工具 / 提示 / 技能 |
| 定时 + 掉线恢复 + 避峰 | `dsh-plugin-automations` | `host_interrupted` 恢复（DSH 未启动 / 休眠 / 阻塞后尽快执行）；`when_idle` 避峰执行；任务状态持久化 |
| 通用定时投递 | `dsh-schedule` | RFC 5545 复现；投递到新会话 / 复用会话 / 现有会话 |
| 长任务不阻塞 | `ctx.jobs` + `tool-jobs` | 后台任务注册、读取、等待、取消，完成通知回会话 |
| 隔离会话 / 出舱 | `ctx.subagents` | fresh / fork / 多种外置后端 |
| 技能分发 | `ctx.skills` + `skill-filesystem` | 文件发现、热监听、按名调用 |
| 只读与沙箱 | sandbox 策略与沙箱 shell | 只读是产品身份 |

## 3. 唯一的真缺口

DSH 没有「数据管道」抽象：DAG 编排、血缘、质量门、物化表。

这不是运行时的缺陷，而是**产品域**。应有自己的插件：

```
数据平面插件
  ├─ pipeline 注册表（声明式 YAML 装载）
  ├─ 执行器（步骤编排、重试、幂等）
  ├─ 质量门（completeness / timeliness / variance / consistency / drift）
  ├─ Golden Truth 登记册
  ├─ 运行登记与血缘
  └─ 工具面（只暴露给 Data Agent preset）
```

## 4. 装配原则（搞干净 = 可重建）

| # | 原则 | 反面（不要这样做） |
|---|---|---|
| A | 人设 / preset / 技能**单一来源在仓库** | 同一份人设写在两处，改一处不影响另一处 |
| B | 按 plane 拆包：host 服务包 + 各 preset 的工具包 | 一个包同时装 L1 服务与 L2 工具 → 所有 preset 被迫共享工具 → 泳道拆不开 |
| C | **自有 composition**，只加载需要的行 | 复用通用发行版 + 逐条 `disabled: true` 做减法 |
| D | 调度归位 | 系统 crontab 直驱脚本，绕过运行时 |
| E | 数据平面做成插件 | 脚本散落磁盘、别人装不了 |

**B 必须先做**：否则两个 preset 无法拥有不同的工具集，「拆泳道」没有技术基础。

## 5. 两个 preset

```
finance-analyst（A 平面）
  ├─ mode: analysis   → 契约 → 指标表 → 报告 / 看板
  ├─ mode: adhoc      → 直达取数 → 标三要素
  └─ mode: fileops    → 文件加工链路
  └─ 工具：契约查询 / 需求下派 / 报告渲染 / 反馈登记 / 知识读取

finance-data（D 平面）
  ├─ 触发：定时 + 需求下派
  └─ 工具：管道运行 / 质量报告 / 血缘查询 / 契约注册 / Golden Truth 登记

审计会话 / 知识整理者：不建常驻 preset —— 以「定时 + 事件触发的隔离会话」形态存在
```

## 6. 调度与可靠性

| 关注点 | 做法 |
|---|---|
| 定时触发 | `dsh-plugin-automations`（可避峰）+ `dsh-schedule`（投递新会话） |
| 掉线恢复 | 任务状态持久化；断点续跑；已完成的按幂等键跳过 |
| 失败可见 | 每次运行登记；「今天哪些表没刷新」单一查询入口 |
| 失败处理 | ① 自动重试 → ② 唤起 agent 处置会话 → ③ 推告警 |
| 长任务 | `ctx.jobs`，不阻塞会话 |
| 确定性 | 常规运行不调 LLM；LLM 只在异常与新数据源探索时介入 |

## 7. 开发 / 生产隔离与回滚

| 层 | 做法 |
|---|---|
| 实例 | 开发用独立 profile 副本 + 独立端口；生产实例保持原样 |
| profile | 可随时从仓库重建（`--from-default-profile` 语义或安装脚本） |
| 插件 | 热重载失败自动回滚保留旧代；卸载即净 |
| 仓库 | git 版本 + 业务回滚点 |

**「可重建」的判据**：新机器 clone + 一条命令，得到同样可用的实例。
## 8. 开源包落地（本仓库）

包拓扑、`cordis.patch.yml` 实例、插件依赖与降级、包内资源与租户数据定位见 [11-packaging.md](11-packaging.md)。

| 包 | 角色 |
|---|---|
| `@finance-agent/bundle` | 唯一安装入口（DSH bundle）：patch 插入 `finance-agent-core` host 行 + `finance-analyst` / `finance-data` 两个 preset |
| `@finance-agent/core` | L1 host 服务（租户路径、知识读取、凭据引用、只读双闸、受管回写、审计）与 `finance-knowledge` skill provider |
| `@finance-agent/tools-analyst` | 分析泳道工具（只挂 `finance-analyst` preset） |
| `@finance-agent/tools-data` | 数据泳道工具（只挂 `finance-data` preset） |

可选外部插件（不打包进本仓库，按需单独安装）：`dsh-plugin-automations`、`dsh-schedule`、`dsh-im`。
缺失时 core 在调用点用 `ctx.get()` 探测并返回结构化降级结果，不写进 `inject`。

相关文档：安装与 Quickstart [10-getting-started.md](10-getting-started.md)；安全规格 [12-security.md](12-security.md)；
存储 [13-storage.md](13-storage.md)；preset / 多租户 / 可观测 [19-presets-tenant-ops.md](19-presets-tenant-ops.md)。
