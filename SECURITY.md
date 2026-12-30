# Security Policy

## Reporting a vulnerability

Please report security issues privately to the maintainers (open a draft
security advisory on the repository host or contact a maintainer directly).
Do not file a public issue with exploit details.

We aim to acknowledge reports within 3 working days.

## Scope

This repository ships DSH plugin packages and specifications. The relevant
security properties are documented in [docs/12-security.md](docs/12-security.md):

- Read-only dual gate (statement policy + read-only connection/capability).
- Credential references (`env:` / `cred:`); values never enter logs, audit or
  model context.
- Prompt-injection boundary for external data entering the knowledge plane.
- PII masking and audit redaction.
- Path-escape rejection for tenant data and package resources.
- Managed write-back channels: explicit whitelist, mandatory audit (fail-closed).

## What is out of scope

- Issues in DSH itself or third-party plugins (report upstream).
- Data of a deployed tenant (this repository contains synthetic data only).
- Misconfiguration that disables both read-only gates deliberately.

## Release checklist

Before any release, maintainers run:

```sh
python3 tools/scan_leaks.py
python3 tools/validate.py
python3 tools/check_repo.py
```

Any residual production identifier or unvalidated schema blocks the release.
