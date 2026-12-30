# Finance Agent knowledge tools

Knowledge-lane tools mounted by the `finance-knowledge` preset. Disjoint from the other lane toolsets.

| Tool | Purpose |
|---|---|
| `list_knowledge_files` | List tenant knowledge files |
| `read_knowledge_file` | Read one knowledge file (path-escape guarded) |
| `list_entities` | List business entity definitions (`knowledge/entities/*.yml`) |
| `list_entity_relationships` | List business entity relationships (`knowledge/entities/relationships.yml`) |
| `list_pending_drafts` | List pending untrusted knowledge drafts (analysis theme/method drafts are excluded) |
| `propose_knowledge_draft` | Write a knowledge draft into `pending/` for human confirmation (entity / entity-relationship / contracts / rules / glossary) |
| `run_knowledge_digest` | Run the daily knowledge graph organizing pass and graph log report |
