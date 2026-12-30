# Finance Agent knowledge tools · detail

Tools mounted only inside the `finance-knowledge` preset. The lane is focused on the
business entity graph: entity definitions and entity relationship records.

- Reads (`list_knowledge_files`, `read_knowledge_file`, `list_entities`, `list_entity_relationships`) go through the `financeAgent` host service, keeping path-escape and pending-draft rules centralized.
- `propose_knowledge_draft` writes only into the tenant `pending/` area (`trust: untrusted`, source recorded); nothing edits `knowledge/` directly. `entity` drafts are merged into the matching entity type file and `entity-relationship` drafts into `knowledge/entities/relationships.yml` after human confirmation. Analysis theme/method drafts belong to the themes preset.
- `list_pending_drafts` hides `analysis-theme` and `analysis-method` drafts.
- `run_knowledge_digest` runs the daily deterministic graph pass: entity/relationship counts, unresolved relationship references, pending entity/relationship drafts, conflict detection, feedback candidates and the graph log report.
- Optional integrations are never required by these tools.
