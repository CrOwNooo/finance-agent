# 14 · 机器可读 Schema 与校验器

> 对应 P1 缺口：把散文 YAML 示例变成可校验的契约；定义不兼容升级策略。

## 1. Schema 清单

位置：`packages/core/schemas/`（随 `@finance-agent/core` 发布，导出 `@finance-agent/core/schemas/*`）。

| 文件 | 校验对象 | 用于 |
|---|---|---|
| `movement-profile.schema.json` | 移动分析 profile（`knowledge/themes/movement-analysis/<tenant>.yml`） | 09 §4.1 |
| `metric-contract.schema.json` | 指标契约文件（`knowledge/metrics/<tenant>-contracts.yml`） | 05 §2.1 |
| `pipeline.schema.json` | 管道声明（`pipelines/<id>.yml`） | 04 §6、15 |
| `quality-gate.schema.json` | 质量门规则集 | 16 |
| `entity-graph.schema.json` | 业务实体定义（`knowledge/entities/{customers,sites,products,suppliers,agreements}.yml`） | 05 §2.2、ADR-0003、23 |
| `entity-relationship.schema.json` | 业务实体关系记录（`knowledge/entities/relationships.yml`） | 05 §2.2、17、23 |
| `business-rule.schema.json` | 业务规则库（`knowledge/business-rules/*.yml`） | 05 §2.3 |
| `tenant-manifest.schema.json` | 租户 `manifest.yml` | 13 |
| `knowledge-draft.schema.json` | 知识草稿（`pending/<draft_id>.json`） | 17 |
| `analysis-themes.schema.json` | 分析主题目录（`knowledge/themes/analysis-themes.yml`） | 23 |
| `analysis-methods.schema.json` | 分析方法目录（`knowledge/themes/analysis-methods.yml`，含可选 `stage` / `baseline`） | 23 |
| `run-record.schema.json` | 运行登记（`runs/<run_id>.json`） | 13、15 |
| `feedback-item.schema.json` | 反馈条目（`feedback.jsonl` 每行） | 18 |

JSON Schema 使用 draft 2020-12 子集；校验器支持：`type`、`required`、`properties`、`additionalProperties`、`items`、`enum`、`const`、`pattern`、`minimum`/`maximum`、`minLength`、`minItems`、`oneOf`/`anyOf`/`allOf`、本地 `$ref`。

## 2. 校验命令

```sh
python3 tools/validate.py                         # 校验全部 schema + mock-data profile/契约
python3 tools/validate.py --schema movement-profile.schema.json path/to/profile.yml
```

- 零第三方依赖（仅 PyYAML，用于读 YAML）；退出码非 0 表示有错。
- 报错格式统一为：`<相对路径>: <JSON 路径>: <原因>`，例如：

  ```
  mock-data/profiles/acme.yml: $.dimensions[0]: missing required property 'null_label'
  ```

## 3. 报错规范（运行时校验器）

校验器（运行时与工具共用同一套规则）返回：

```json
{
  "ok": false,
  "errors": [
    { "code": "schema-invalid", "path": "$.segments.paths.A.steps[1]", "message": "step 'site' is not a declared dimension" }
  ]
}
```

| code | 含义 |
|---|---|
| `schema-invalid` | 不满足 JSON Schema |
| `profile-reference-invalid` | profile 引用不存在的维度/契约/truth |
| `profile-semantic-invalid` | 映射值重叠、bands 未按 min 递减、closure_tolerance ≤ 0 等语义错误 |
| `contract-missing` | 引用的指标契约 key 不存在 |
| `schema-version-unsupported` | schema_version 高于当前代码支持 |

**语义校验**（在 schema 之外，由 `validate_profile` / `validate_contract` 实现）：

- 维度 id 唯一；`field`/`concat` 引用的列在 fact 表存在；
- `segments.mapping` 值不重叠；`unmapped: fail` 时数据中出现未映射值即阻断；
- 每个 segment 有对应 `paths`；`steps` 引用的维度已声明；
- `thresholds.bands` 按 `min` 递减；`guards.closure_tolerance_*` 为正；
- 指标契约 `key` 唯一；`source` 的 truth 已登记。

## 4. schema_version 升级策略

| 变更类型 | 是否升 `schema_version` | 兼容性 | 处理 |
|---|---|---|---|
| 新增可选字段 | 否（或 +0） | 向前/向后兼容 | 旧文件直接通过 |
| 新增必填字段 | 是（+1） | 不兼容 | 提供迁移脚本 + 校验器报错提示迁移命令 |
| 枚举值变更 | 是（+1） | 不兼容 | 同上 |
| 语义变更（同名字段含义变化） | 是（主版本，如 1 → 2） | 不兼容 | 拒绝加载旧版本；提供导出/转换工具 |

规则：

1. 代码支持 `schema_version` 的区间 `[min_supported, max_supported]`，超出即报 `schema-version-unsupported`，不猜测。
2. 升级只能前进；旧版本文件由迁移脚本显式转换并保留原文件备份。
3. 每个 schema 的 `$id` 带版本化路径（`https://finance-agent.dev/schemas/<name>.schema.json`）；破坏性变更新增 `v2` 文件而不是原地修改。
