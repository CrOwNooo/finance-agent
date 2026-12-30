# 20 · 测试与验收机制

> 对应 P1 缺口：黄金期望输出与断言脚本、schema 单测、连接器契约测试、e2e smoke、CI。

## 1. 测试分层

| 层 | 范围 | 工具 | 当前状态 |
|---|---|---|---|
| 静态检查 | 脱敏扫描、schema 校验、包清单、pipeline 模板、golden、JS 语法 | `tools/scan_leaks.py`、`tools/validate.py`、`tools/check_repo.py` | 已实现（CI 运行） |
| 单元测试 | core 纯函数（路径/凭据/只读闸/租户初始化/插件 apply） | `node tools/test_core.mjs`、`node tests/plugin-smoke.mjs` | 已实现 |
| 治理/知识写入 | 草稿/冲突/确认、实体归一、反馈状态机、成本未配价 | `node tests/governance.mjs` | 已实现 |
| 连接器契约 | 只读双闸、分页/游标、路径逃逸、错误分类 | `node tests/connectors.mjs` | 已实现（CSV/SQLite/HTTP） |
| 黄金期望 | mock-data 锚点、标签覆盖、守卫与降级、闭合残差 | `node tests/e2e.mjs` 对比 `mock-data/golden/<tenant>.movement.json` | 已实现 |
| E2E smoke | init tenant → import mock → 跑管道 → 移动分析 → 报告/只读页 → scope 重算 → 重渲染 | `node tests/e2e.mjs` | 已实现 |
| 性能 | 19 §5.4 目标（管道 ≤10s、内核 ≤2s、热路径 p95 ≤2s、知识读取 ≤100ms） | `node tests/perf.mjs` | 已实现 |

## 2. 黄金期望输出（mock-data）

`mock-data/sources.yml` 的 `expected` 是权威断言源：

| 断言 | acme | retail |
|---|---|---|
| anchor / base | `2026-10` / `2026-09`（`2026-11` 收入环比 ≈ 8% < 80%，不选为锚点） | 同左 |
| windows | `[mom, ytd]`；YTD `2026-01..2026-10` vs `2025-01..2025-10` | 同左 |
| 7 类标签 | 同步改善 / 双降 / 盈利压力 / 收入收缩但毛利增加 / 收入基数异常 / 无收入 / 其他变化 | 同左 |
| 守卫 | 负收入冲正保留；无成本行 DQ；零收入有成本 `zero_adj`；基期/本期为零；维度缺失归一；过滤行与脏日期排除 | 退货负收入保留；其余同左 |
| 闭合 | 量价残差 0；毛利率三层残差 ≤ 0.01pp；分段加总 = 大盘 | 同左 |

**黄金文件**：`run_movement` 的结构化输出（不含时间戳/运行 id）已固化为
`mock-data/golden/<tenant>.movement.json`（`node tests/e2e.mjs --update-golden` 可显式更新），测试比较：
- 结构字段（anchor/base/windows/labels/quality）严格相等；
- 浮点字段容差 `1e-6`（展示层舍入前比较）；
- 任何变更需显式更新 golden 并在 PR 说明原因。

## 3. Schema 单测

`tools/validate.py` 已覆盖：
- 所有 schema 是合法 JSON；
- `mock-data/profiles/*.yml` 符合 `movement-profile.schema.json`；
- `mock-data/*/metric-contracts.yml` 符合 `metric-contract.schema.json`；
- 负例测试（已实现）：缺字段、类型错误、枚举错误、缺 field/concat 的维度、契约缺 definition 均应报错。

## 4. 连接器契约测试

每个连接器必须通过：
1. 写语句被闸 1 拒绝（`assertReadOnlySql`）；
2. 只读连接拒绝写（闸 2，SQLite `readOnly: true` 验证）；
3. 分页/游标：全量 = 分页拼接；
4. 取消：`AbortSignal` 触发后连接关闭、无悬挂；
5. 错误分类：无凭据 → `auth-error`、不可达 → `network-error`、超时 → `timeout`；
6. 凭据不进入日志（`redact` 后不含明文）。

## 5. E2E smoke（开源 MVP 切片）

```
1. 安装 @finance-agent/bundle（本地目录或打包 tgz）
2. init-tenant --tenant acme
3. import-mock --tenant acme --source mock-data/acme/settle_detail.csv --profile ... --contracts ...
4. run-pipeline --tenant acme --pipeline movement_cube
5. run-movement --tenant acme
6. 断言：anchor=2026-10、base=2026-09、7 类标签覆盖、closure 空、quality.dq 包含无成本行、结果匹配 golden
```

## 6. CI

`.github/workflows/ci.yml` 每次 push/PR 运行：

1. `python3 tools/scan_leaks.py`（必须 0 命中）
2. `python3 tools/validate.py`
3. `python3 tools/check_repo.py`
4. `node tools/test_core.mjs`
5. `node tests/governance.mjs`
6. `node tests/connectors.mjs`
7. `node tests/plugin-smoke.mjs`
8. `node tests/e2e.mjs`（黄金输出对比 + scope 重算）
9. `node tests/perf.mjs`（性能目标）
10. `python3 mock-data/generate.py && git diff --exit-code mock-data/`（确定性生成校验）

本地等价命令：`npm run verify`。
