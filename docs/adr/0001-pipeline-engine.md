# ADR-0001 · 管道执行引擎（关闭 OQ-1）

- 状态：已接受（2026-12-28）
- 决策者：项目组
- 相关：[04-data-agent.md](../04-data-agent.md)、[15-pipeline-connectors.md](../15-pipeline-connectors.md)

## 背景

OQ-1 曾倾向「自研轻量 DAG，规模化再评估」。开源包需要零外部依赖可跑，且管道执行必须复用运行登记、血缘与审计。

## 决策

采用**自研轻量 DAG 执行器**（`@finance-agent/core` 的 pipeline 模块），不引入 Airflow / Dagster / Prefect 等外部编排器。

- 管道是声明式 YAML（`pipeline.schema.json`），步骤 `depends_on` 构成 DAG。
- 执行器只做：拓扑排序、并发限制、重试/退避、超时/取消、幂等键、运行登记（`runs`/`run_steps`）、质量门调用、产物版本与 GC。
- 调度触发（cron / 掉线恢复 / 避峰）委托给 DSH 的 `dsh-plugin-automations` / `dsh-schedule`（可选）；执行器本身不内嵌 cron 守护进程，可由 CLI/工具/定时会话触发。
- 执行状态与血缘写 `store.sqlite`（见 ADR-0004）。

## 理由

1. 零外部依赖：符合开源包「装上即跑」。
2. 运行登记、审计、幂等与知识平面共享同一套租户目录和存储。
3. 规模边界清晰：单租户并发 ≤ 16、管道步骤 ≤ 数百；超出后由外部编排器调用同一执行器入口（`runPipeline()`），不改声明模型。

## 后果

- 需要自己维护执行器语义与测试（见 [15](../15-pipeline-connectors.md)、[20](../20-testing.md)）。
- 不支持跨主机分布式调度；多机扩展留给未来集成。

## 替代方案

| 方案 | 未选原因 |
|---|---|
| 外部编排器（Airflow 等） | 引入重依赖与独立部署，违背零依赖可跑 |
| 纯脚本 + 系统 crontab | 绕过运行登记、幂等与审计（07 §4 原则 D 的反面） |
