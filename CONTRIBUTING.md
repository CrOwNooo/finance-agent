# Contributing

Thanks for considering a contribution to Finance Agent.

## Ground rules

- **Clean slate**: do not import code, field names, product categories or data
  from any production system. Everything in this repository is synthetic or
  generic.
- **Contracts first**: metric definitions live in metric contracts; never
  hard-code a metric formula in a script or prompt.
- **Deterministic by default**: routine data work runs as reproducible
  pipelines; LLM only handles orchestration, anomaly handling and request
  translation.
- **Read-only by identity**: no source-system writes; only managed write-back
  channels with an audit trail.
- **Docs in Chinese, code identifiers in English**: keep requirement ids stable
  (R-*) and reference them by id.

## Development setup

Prerequisites: Node.js `>= 22.5`, Python `>= 3.10` with PyYAML (tooling only).

```sh
python3 tools/scan_leaks.py      # desensitization scan (must be 0 hits)
python3 tools/validate.py        # schema validation for mock-data and packages
python3 tools/check_repo.py      # package manifest / locale / patch / mock-data checks
```

`mock-data/` is generated deterministically:

```sh
python3 mock-data/generate.py
```

## Pull requests

1. Keep changes scoped to one concern; update the affected doc under `docs/`.
2. Add or update a schema/check in `tools/` when you add a new machine-readable
   file type or package.
3. Run all three checks above before opening a PR; CI runs them as well.
4. Do not commit tenant data, credentials, logs or generated SQLite files.
5. New public APIs, storage formats or dependency changes need an ADR under
   `docs/adr/`.

## Reporting security issues

See [SECURITY.md](SECURITY.md). Do not open public issues for vulnerabilities.
