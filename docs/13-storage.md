# 13 · 存储格式与目录布局

> 决策见 [ADR-0004](adr/0004-storage-format.md)。对应需求 R-DATA-05/06/17/23、R-TENANT-01/02。

## 1. 租户目录布局

```
$DSH_HOME/finance-agent/                    # tenantRoot（可配置）
├── credentials/                            # 仅凭据文件（0600），不随仓库分发
├── instance/                               # 实例级运行态（见 22）
│   ├── agents.yml                          # 模块注册表（7 个模块）
│   ├── runs/<run_id>.json                  # 运行记录
│   ├── themes/<tenant>.json                # 主题/方法目录审计快照（themes 模块）
│   ├── reports/themes/<tenant>-<date>.md   # 主题/方法每日目录报告
│   ├── rsi/…                               # RSI 需求/会话/汇总/建议
│   └── reviews/<date>.json                 # 每日复核结论
└── tenants/<tenantId>/
    ├── manifest.yml                        # schema_version / writeback / pii_policy
    ├── store.sqlite                        # 运行态与数据表（默认存储）
    ├── store.sqlite.bak.<ts>               # 迁移前自动备份
    ├── store.lock                          # 单写者文件锁
    ├── knowledge/                          # 知识平面（权威文件资产）
    │   ├── metrics/<tenant>-contracts.yml
    │   ├── entities/{customers,sites,products,suppliers,agreements}.yml
    │   ├── entities/relationships.yml            # 实体关系记录（knowledge 模块维护）
    │   ├── business-rules/{filters-and-conventions,known-pitfalls}.yml
    │   ├── themes/
    │   │   ├── movement-analysis/<tenant>.yml   # 移动分析 profile（knowledge 模块）
    │   │   ├── analysis-themes.yml              # 分析主题目录（themes 模块维护）
    │   │   └── analysis-methods.yml             # 分析方法目录（themes 模块维护）
    │   └── golden-truth.yml
    ├── pending/                            # 草稿区（untrusted，待人工确认）
    │   └── <draft_id>.json
    ├── runs/                               # 运行登记（每 run 一个 JSON，供工具直读）
    │   └── <run_id>.json
    ├── artifacts/                          # 产物（按 run_id/版本分目录）
    │   ├── raw/                            # 抽取的原始文件
    │   └── <pipeline>/<run_id>/
    ├── requests/                           # A → D 指标下派请求
    │   └── <request_id>.json
    └── feedback.jsonl                      # 反馈归集（append-only）
```

## 2. 各数据的存储位置与格式

| 数据 | 位置 | 格式 | 说明 |
|---|---|---|---|
| Golden Truth 登记册 | `knowledge/golden-truth.yml` | YAML | 人可读、可 diff；字段见 04 §4.1 |
| Golden Truth 数据 | `store.sqlite` 表 `gt_<truth_id>` | SQLite 表 | 由管道抽取/清洗写入；schema 与登记册一致 |
| 指标契约 / 实体 / 规则 / 主题 profile | `knowledge/**` | YAML | 权威文件资产，git 可 diff |
| 实体关系记录 | `knowledge/entities/relationships.yml` | YAML | `source → type → target`；由 `knowledge` 模块维护，与实体定义一同构成知识图谱 |
| 知识图谱整理日志 | `instance/reports/knowledge/<tenant>-<date>.md` | Markdown | 每日图谱整理结果（实体/关系统计、冲突、待确认草稿），工作台「知识库」页签展示 |
| 分析主题 / 分析方法目录 | `knowledge/themes/analysis-themes.yml`、`analysis-methods.yml` | YAML | 知识平面资产，由 `themes` 模块维护；只读共享 |
| 实例运行态（模块注册表、运行记录、主题审计、RSI、复核） | `instance/**` | YAML / JSON / MD | 实例级、不按租户拆分；主题审计报告按租户分文件（见 22、23） |
| movement cube / 指标表 | `store.sqlite` 表 `cube_*` / `metric_*` | SQLite 表 | 按 `segments.paths` 逐路径物化；带 `contract_version`、`run_id` |
| 运行登记 | `store.sqlite` 表 `runs`、`run_steps` + `runs/<run_id>.json` 镜像 | SQLite + JSON | JSON 镜像供工具与人工直读 |
| 血缘 | `store.sqlite` 表 `lineage` | SQLite | 每次产出记录输入 truth、规则版本、契约版本、run_id |
| 审计 | `store.sqlite` 表 `audit_log` | SQLite（append-only） | 不提供 update/delete 接口 |
| 成本 | `store.sqlite` 表 `cost_events` | SQLite | 模型调用与运行耗时；未配价显式标注 |
| 反馈 / 工单 | `feedback.jsonl` + `store.sqlite` 表 `feedback`、`tickets` | JSONL + SQLite | 归集 append-only，状态机见 18 |
| 产物（报告/看板/导出） | `artifacts/<pipeline>/<run_id>/` | 文件 | 每次运行新版本，旧版本可 GC |

## 3. 核心表 DDL（SQLite）

```sql
CREATE TABLE IF NOT EXISTS migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  run_id TEXT PRIMARY KEY,
  pipeline TEXT NOT NULL,
  tenant TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','blocked','cancelled')),
  idempotent_key TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_runs_pipeline_started ON runs(pipeline, started_at);

CREATE TABLE IF NOT EXISTS run_steps (
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  step_id TEXT NOT NULL,
  status TEXT NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 1,
  started_at TEXT,
  finished_at TEXT,
  metrics_json TEXT,
  error TEXT,
  PRIMARY KEY (run_id, step_id)
);

CREATE TABLE IF NOT EXISTS lineage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  output_ref TEXT NOT NULL,
  input_ref TEXT NOT NULL,
  truth_id TEXT,
  rule_version TEXT,
  contract_key TEXT,
  contract_version INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  actor TEXT,
  session_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  result TEXT,
  detail_hash TEXT,
  detail_json TEXT
);

CREATE TABLE IF NOT EXISTS cost_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  run_id TEXT,
  kind TEXT NOT NULL,          -- llm | compute | storage
  model TEXT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  amount REAL,
  currency TEXT,
  price_status TEXT NOT NULL DEFAULT 'unpriced'  -- priced | unpriced
);

CREATE TABLE IF NOT EXISTS gates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  step_id TEXT NOT NULL,
  check_name TEXT NOT NULL,
  passed INTEGER NOT NULL,
  blocking INTEGER NOT NULL,
  expected TEXT,
  actual TEXT,
  action TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  target TEXT NOT NULL,
  text TEXT NOT NULL,
  author TEXT,
  created_at TEXT NOT NULL,
  state TEXT NOT NULL,
  category TEXT,
  ticket TEXT,
  notified_at TEXT
);

CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,          -- requirement | data-quality | template-change
  title TEXT NOT NULL,
  body TEXT,
  state TEXT NOT NULL,         -- open | confirmed | scheduled | in-progress | done | rejected
  source_feedback TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

Golden Truth 与物化表按内容建表（列由登记册 schema 生成），统一附加列：
`_run_id TEXT`、`_period TEXT`、`_contract_version INTEGER`、`_row_hash TEXT`。

## 4. 并发写规则

| 层 | 规则 |
|---|---|
| SQLite | `PRAGMA journal_mode=WAL`；`PRAGMA busy_timeout=5000`；每租户单写者：进程内串行队列 + `store.lock` 文件锁（跨进程），拿不到锁等待 ≤ 5s 后返回 `store-busy` |
| 事务边界 | 每个步骤一个事务；步骤产物先写临时表/临时文件，成功校验后在同一事务内切换（原子替换），失败回滚 |
| 知识平面 | 只写 `pending/`（每草稿独立文件，`wx` 独占创建）；确认动作由单写者串行应用（见 17 §5） |
| 运行登记 JSON 镜像 | 先写 `runs/.tmp-<run_id>` 再 rename（原子） |
| 反馈 JSONL | 单进程 append；跨进程用 `feedback.lock` 文件锁 |

## 5. schema_version 与迁移

- 每个存储/知识文件带 `schema_version`（整数）。
- `store.sqlite` 迁移脚本在 `packages/core/migrations/NNNN_<name>.sql`，按版本号顺序执行，记录到 `migrations` 表。
- 升级规则：
  1. 读取当前版本；若大于代码支持的最大版本 → 拒绝启动并提示升级包（不降级写入）。
  2. 若小于当前版本 → 自动备份 `store.sqlite.bak.<ts>` 后执行缺失迁移。
  3. 不兼容大版本（`schema_version` 主版本变化）→ 提供 `export` / `import` 命令，新库写入，旧库保留只读。
- YAML 知识文件：`schema_version` 不匹配时校验器报错；升级由 `tools/validate.py` 与迁移脚本处理，不静默改写。

## 6. 备份 / 恢复 / GC / 保留

| 操作 | 规则 |
|---|---|
| 备份 | 关闭写入（或使用 SQLite 在线备份 API）复制 `store.sqlite` + `knowledge/` + `manifest.yml` 到 `<root>/backups/<tenant>/<ts>/`；凭据目录**不**进备份 |
| 恢复 | 停止写者 → 校验 `schema_version` → 还原文件 → 重建索引；审计记录 `restore` 事件 |
| 产物 GC | 默认保留最近 N=30 次运行的 `artifacts/`；被看板/报告引用的版本不删除；GC 前记录审计 |
| 运行登记保留 | `runs` 默认保留 180 天，过期归档到 `artifacts/archive/`（可配置） |
| 卸载数据保留 | 卸载 bundle 不删租户数据；显式 `clean.mjs --tenant <id> --confirm` 才删除，且先写审计 |
