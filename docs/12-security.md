# 12 · 安全规格

> 对应 P0 缺口 7：把「只读为产品身份」从一句话补成可实现的规格。
> 对应需求：R-CONST-01、R-SEC-01 ~ R-SEC-06（见 [02-requirements.md](02-requirements.md) §7）。

## 1. 只读双闸

「不向源系统写入」由两道独立闸门共同保证，任何一道拒绝即不执行：

| 闸 | 位置 | 做什么 | 失败结果 |
|---|---|---|---|
| 闸 1 · 语句/操作策略闸 | `@finance-agent/core` `lib/readonly.js` | 对 SQL 与操作类型做白名单校验 | 抛出 `ReadOnlyViolation`，不打开连接 |
| 闸 2 · 连接/能力闸 | 连接器实现（见 [15-pipeline-connectors.md](15-pipeline-connectors.md)） | 以只读方式打开数据源；连接器对象只暴露 `query/read/stream`，没有写方法 | 驱动层拒绝（如 SQLite `readOnly: true`） |

### 1.1 闸 1 规则（默认拒绝）

- 允许的语句首关键字：`SELECT`、`WITH`、`EXPLAIN`、`PRAGMA`（仅查询型）、`DESCRIBE`/`SHOW`。
- 拒绝的关键字（任意位置，忽略大小写与注释后匹配）：`INSERT`、`UPDATE`、`DELETE`、`MERGE`、`REPLACE`、`CREATE`、`ALTER`、`DROP`、`TRUNCATE`、`ATTACH`、`DETACH`、`COPY`、`CALL`、`EXEC`、`GRANT`、`REVOKE`、`LOCK`、`VACUUM`、`PRAGMA ...=...` 写形式。
- 多语句一律拒绝（分号分隔后只允许单条）。
- 参数化查询：值走绑定参数，不做字符串拼接。
- 闸 1 是**静态检查**，不能替代闸 2；两者都必须通过。

### 1.2 受管回写通道（唯一允许写的路径）

写只允许经由显式登记的「受管回写通道」（如发布看板到目标系统），并且：

1. 通道在 `manifest.yml` 的 `writeback:` 白名单中显式声明，默认空（无通道 = 完全只读）；
2. 每次写调用记录审计事件：`who`（agent/session）、`what`（通道 id、目标、内容摘要 hash）、`when`、`runId`、`contractVersion`；
3. 写内容不得包含凭据或未脱敏 PII；
4. 审计写入失败则回写失败（fail-closed），不允许「写了但没留痕」；
5. 回写通道不暴露给分析泳道的工具集（只给数据泳道/发布步骤）。

## 2. 凭据存储与引用

| 项 | 规则 |
|---|---|
| 引用语法 | `env:VAR_NAME`、`cred:NAME`（其他前缀视为无效引用，报错） |
| `env:` 解析 | 读取进程环境变量；未设置时报 `credential-missing`，不返回空串 |
| `cred:` 解析 | 读取 `$DSH_HOME/credentials/finance-agent/<NAME>`（权限 `0600`，目录 `0700`）；优先 `env:` 可覆盖 |
| 落盘格式 | 仅支持单行明文文件或用户自行接入的 DSH 凭据库；**禁止**把凭据写进 `manifest.yml`、`knowledge/`、管道 YAML、日志 |
| 日志脱敏 | 所有日志/审计/错误消息经过 `redact()`：命中 `env:`/`cred:` 解析出的值、`Authorization`/`token`/`password`/`secret` 字段的值一律替换为 `***` |
| 工具输出 | 工具返回凭据时只返回引用名，不返回值；`resolveCredential` 的结果不进入模型上下文 |
| 配置校验 | 任何 YAML/JSON 若在非凭据位置出现形似密钥的长随机串，校验器告警（见 `tools/validate.py`） |

## 3. 外部数据进入知识平面的边界（Prompt Injection）

知识平面的读侧是文件资产，但**写入**的内容可能来自外部数据（会话、反馈、线上表格、HTTP API）。边界规则：

1. **外部数据不是指令**：从外部数据抽取的文本在进入 `pending/` 草稿时，必须放在结构化字段（`evidence` / `quote`）中，并标记 `source.kind` 与 `source.ref`；不得直接拼进 agent 系统提示。
2. **引用即数据**：技能与工具在读取知识时只把知识文件当数据渲染；`SKILL.md` 与规则文件中的指令性文本只来自经人工确认的权威文件。
3. **不可信内容隔离**：`pending/` 草稿带 `trust: untrusted` 标记；在人工确认前，读侧不把 `pending/` 内容注入任何 agent 的上下文（只对整理者/审核者可见）。
4. **来源可追溯**：每条知识带 `source: { kind, ref, captured_at, actor }`；无来源的草稿拒绝入队。
5. **审计**：知识确认动作记审计事件（谁、何时、从哪条草稿、改成什么）。
6. **不执行外部内容**：知识/反馈/外部表格中的文本不得被当作 SQL、shell 命令或工具参数直接执行；需要执行时走参数化与只读闸。

## 4. PII 与审计脱敏

| 数据 | 处理 |
|---|---|
| 源数据中的 PII（手机号、邮箱、证件号、银行卡号、姓名） | 抽取阶段按租户 `pii_policy` 脱敏或哈希；默认对疑似字段（正则 + 列名）打 `pii` 标签，未确认前不进 Golden Truth 的对外产物 |
| 日志 | 结构化 JSON 日志；默认不记录行级数据；错误消息只记录字段名与错误码，不记录值 |
| 审计事件 | 记录 `actor/sessionId/action/target/result/hash`，不记录原始敏感值；如需关联原值只记 SHA-256 摘要 |
| 报告/看板 | 展示层默认聚合；明细下钻需显式权限且带 `pii` 标注 |
| 导出 | 导出文件带 `pii` 标记与来源；禁止把凭据或原始 PII 写入 `artifacts/` 以外的路径 |

## 5. 路径逃逸

- 所有租户数据访问走 `tenantPath(tenantId, ...segments)`：`tenantId` 先按白名单正则校验；`segments` 经 `path.resolve` 后必须仍在租户根内（`path.relative` 不以 `..` 开头且不是绝对路径）。
- 知识读取 `readKnowledge(tenantId, relPath)` 同样校验，只允许 `knowledge/` 与 `pending/` 下的文件；拒绝符号链接指向租户根外。
- 包内资源只经 `import.meta.url` 解析；不接受用户传入的绝对路径作为资源路径。
- 连接器读取本地文件时，文件根目录由配置声明（`allowedRoots`），默认拒绝根目录外路径。

## 6. 审计边界

| 事件 | 是否必审计 | 存储 |
|---|---|---|
| 管道运行开始/结束/失败 | 是 | `store.sqlite` 的 `runs`/`audit_log` |
| 质量门阻断 | 是 | `audit_log` |
| 知识草稿写入/确认/拒绝 | 是 | `audit_log` + `pending/` 文件 |
| 受管回写 | 是（fail-closed） | `audit_log` |
| 凭据解析 | 只记引用名与结果（成功/失败），不记值 | `audit_log` |
| 租户初始化/卸载 | 是 | `audit_log` |
| 只读闸拒绝 | 是 | `audit_log` |

审计表只追加（append-only），应用层不提供更新/删除接口；清理只允许按保留策略整批归档。
