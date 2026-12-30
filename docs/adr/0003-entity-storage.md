# ADR-0003 · 实体图谱存储（关闭 OQ-3）

- 状态：已接受（2026-12-28）
- 相关：[05-knowledge-plane.md](../05-knowledge-plane.md)、[13-storage.md](../13-storage.md)

## 背景

OQ-3 曾倾向 YAML（可 diff），超万级再换。实体图谱需要别名归一与影响面反查。

## 决策

**默认 YAML 文件资产**（`knowledge/entities/*.yml`，schema 见 `entity-graph.schema.json`），读取时在内存建立别名索引（规范化后的 canonical/aliases → entity id）。

- 归一匹配规则（按优先级）：精确匹配 → 去空白/全半角/大小写归一 → 别名表 → 未命中报 `unresolved-entity`（不静默新建）。
- 规模阈值：单租户实体 > 10,000 时，迁移到 `store.sqlite` 的 `entities` / `entity_aliases` 表（字段与 YAML 同构），YAML 文件保留为导出视图。
- 写入仍走知识平面草稿 + 人工确认（别名/术语可自动确认，实体合并需人工确认）。

## 理由

1. YAML 可 diff、可 git、可 review，符合知识平面原则。
2. 单租户财务实体通常为百到千级，YAML 足够。
3. 迁移路径明确，不需要图数据库。

## 后果

- 并发写入由知识平面串行机制保证（单写者锁 + 草稿区），不直接改 YAML。
