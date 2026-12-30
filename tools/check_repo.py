#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Repository consistency checks for the open-source bundle.

Covers:
  - package manifests (engines.dsh, peer ranges, type module, exports/files, no workspace:)
  - bundle patch rows and preset declarations
  - display metadata (locale meta.title/description/detail), icon, DETAIL docs
  - mock-data consistency (period field, dimensions, filter columns, mapping coverage, row counts)
  - JavaScript syntax of package entry points

Usage: python3 tools/check_repo.py
"""
from __future__ import annotations

import csv
import json
import os
import re
import subprocess
import sys

import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACKAGES = os.path.join(ROOT, "packages")
SEMVER_RANGE = re.compile(r"^(\^|~|>=|<=|>|<|=)?\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$")
FAILURES: list[str] = []


def fail(message: str):
    FAILURES.append(message)
    print(f"FAIL: {message}", file=sys.stderr)


def ok(message: str):
    print(f"ok: {message}")


class AnyTagLoader(yaml.SafeLoader):
    """SafeLoader that keeps unknown tags (such as !!js) as plain scalars."""


def _unknown(loader, tag_suffix, node):
    if isinstance(node, yaml.ScalarNode):
        return f"!!{tag_suffix} {node.value}"
    if isinstance(node, yaml.SequenceNode):
        return loader.construct_sequence(node)
    return loader.construct_mapping(node)


AnyTagLoader.add_multi_constructor("!", _unknown)
AnyTagLoader.add_constructor(
    "tag:yaml.org,2002:js",
    lambda loader, node: f"!!js {node.value}",
)


def load_yaml(path):
    with open(path, "r", encoding="utf-8") as f:
        return yaml.load(f, Loader=AnyTagLoader)


def check_manifest(pkg_dir):
    manifest_path = os.path.join(pkg_dir, "package.json")
    if not os.path.isfile(manifest_path):
        fail(f"{os.path.relpath(pkg_dir, ROOT)}: missing package.json")
        return None
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)
    name = manifest.get("name")
    for field in ("name", "version", "license", "description"):
        if not manifest.get(field):
            fail(f"{name}: missing field {field}")
    if manifest.get("type") != "module":
        fail(f"{name}: type must be module")
    engines = manifest.get("engines", {})
    dsh = engines.get("dsh")
    if not isinstance(dsh, str) or "workspace:" in dsh or not SEMVER_RANGE.match(dsh):
        fail(f"{name}: engines.dsh must be a SemVer range, got {dsh!r}")
    for section in ("dependencies", "peerDependencies", "devDependencies"):
        for dep, spec in (manifest.get(section) or {}).items():
            if isinstance(spec, str) and spec.startswith("workspace:"):
                fail(f"{name}: {section}.{dep} uses workspace: range")
            if section == "peerDependencies" and dep.startswith("@deepseek-ai/") and not SEMVER_RANGE.match(spec):
                fail(f"{name}: peer {dep} must be a SemVer range, got {spec!r}")
    if not isinstance(manifest.get("exports"), dict) or not manifest["exports"]:
        fail(f"{name}: missing exports")
    if not isinstance(manifest.get("files"), list) or not manifest["files"]:
        fail(f"{name}: missing files")
    is_bundle = isinstance(manifest.get("dsh"), dict) and isinstance(manifest["dsh"].get("bundle"), dict)
    if is_bundle:
        patch = manifest["dsh"]["bundle"].get("patch")
        if not isinstance(patch, str) or not patch:
            fail(f"{name}: dsh.bundle.patch missing")
        else:
            patch_path = os.path.join(pkg_dir, patch)
            if not os.path.isfile(patch_path):
                fail(f"{name}: dsh.bundle.patch file not found: {patch}")
    else:
        main = manifest.get("main")
        if not main or not os.path.isfile(os.path.join(pkg_dir, main)):
            fail(f"{name}: main entry missing ({main})")
    # display metadata
    locale_dir = os.path.join(pkg_dir, "locale")
    if os.path.isdir(locale_dir):
        for lang in ("en", "zh"):
            locale_path = os.path.join(locale_dir, f"{lang}.json")
            if not os.path.isfile(locale_path):
                fail(f"{name}: missing locale/{lang}.json")
                continue
            with open(locale_path, "r", encoding="utf-8") as f:
                meta = json.load(f).get("meta", {})
            for key in ("title", "description"):
                if not meta.get(key):
                    fail(f"{name}: locale/{lang}.json missing meta.{key}")
            detail = meta.get("detail")
            if detail and not os.path.isfile(os.path.join(pkg_dir, detail)):
                fail(f"{name}: locale/{lang}.json detail file missing: {detail}")
    icon = os.path.join(pkg_dir, "icon.svg")
    if not os.path.isfile(icon):
        fail(f"{name}: missing icon.svg")
    else:
        with open(icon, "r", encoding="utf-8") as f:
            if "<svg" not in f.read():
                fail(f"{name}: icon.svg is not SVG")
    for rel in ("README.md", "docs/DETAIL.md"):
        if not os.path.isfile(os.path.join(pkg_dir, rel)):
            fail(f"{name}: missing {rel}")
    return manifest


def check_bundle_patch():
    patch_path = os.path.join(PACKAGES, "bundle", "cordis.patch.yml")
    if not os.path.isfile(patch_path):
        fail("bundle: cordis.patch.yml missing")
        return
    data = load_yaml(patch_path)
    rows = []
    for operation in data:
        rows.extend(operation.get("insert", []))
    ids = [row.get("id") for row in rows]
    if len(ids) != len(set(ids)):
        fail(f"bundle patch: duplicate row ids: {ids}")
    by_id = {row["id"]: row for row in rows}
    core = by_id.get("finance-agent-core")
    if not core or core.get("name") != "@finance-agent/core":
        fail("bundle patch: finance-agent-core row missing or wrong package")
    if not isinstance((core or {}).get("config", {}).get("tenantRoot"), str):
        fail("bundle patch: finance-agent-core config.tenantRoot missing")
    for row_id, preset_id, tools_pkg in (
        ("preset-finance-analyst", "finance-analyst", "@finance-agent/tools-analyst"),
        ("preset-finance-data", "finance-data", "@finance-agent/tools-data"),
        ("preset-finance-governance", "finance-governance", "@finance-agent/tools-governance"),
        ("preset-finance-knowledge", "finance-knowledge", "@finance-agent/tools-knowledge"),
        ("preset-finance-review", "finance-review", "@finance-agent/tools-review"),
        ("preset-finance-themes", "finance-themes", "@finance-agent/tools-themes"),
        ("preset-finance-rsi", "finance-rsi", "@finance-agent/tools-rsi"),
    ):
        row = by_id.get(row_id)
        if not row or row.get("name") != "@deepseek-ai/dsh-agent-preset":
            fail(f"bundle patch: {row_id} row missing")
            continue
        config = row.get("config", {})
        if config.get("id") != preset_id:
            fail(f"bundle patch: {row_id} config.id must be {preset_id}")
        names = [plugin.get("name") for plugin in config.get("plugins", [])]
        if tools_pkg not in names:
            fail(f"bundle patch: {row_id} does not mount {tools_pkg}")
        if not any(name == "@deepseek-ai/dsh-persona" for name in names):
            fail(f"bundle patch: {row_id} has no persona")
    console_row = by_id.get("finance-agent-console")
    if not console_row or console_row.get("name") != "@finance-agent/console":
        fail("bundle patch: finance-agent-console row missing or wrong package")
    console_pkg = os.path.join(PACKAGES, "console")
    console_manifest_path = os.path.join(console_pkg, "package.json")
    if not os.path.isfile(console_manifest_path):
        fail("console: package.json missing")
    else:
        with open(console_manifest_path, "r", encoding="utf-8") as f:
            console_manifest = json.load(f)
        client = console_manifest.get("dsh", {}).get("client")
        if not isinstance(client, dict) or client.get("platform") != "web":
            fail("console: dsh.client.platform must be web")
        client_export = (console_manifest.get("exports") or {}).get("./client")
        if not isinstance(client_export, str) or not os.path.isfile(os.path.join(console_pkg, client_export)):
            fail("console: exports['./client'] file missing")
    ok("bundle patch rows")


def check_tool_names():
    seen = {}
    for pkg in sorted(os.listdir(PACKAGES)):
        if not pkg.startswith("tools-"):
            continue
        entry = os.path.join(PACKAGES, pkg, "lib", "index.js")
        if not os.path.isfile(entry):
            continue
        with open(entry, "r", encoding="utf-8") as f:
            text = f.read()
        names = sorted(set(re.findall(r"\bname:\s*'([a-z0-9_]+)'", text)))
        if not names:
            fail(f"{pkg}: no registered tool names found")
            continue
        for tool_name in names:
            if tool_name in seen:
                fail(f"tool name '{tool_name}' is registered by both {seen[tool_name]} and {pkg}")
            seen[tool_name] = pkg
        ok(f"{pkg}: tools {', '.join(names)}")


def check_pipeline_templates():
    templates = os.path.join(PACKAGES, "core", "templates", "pipelines")
    if not os.path.isdir(templates):
        fail("core: templates/pipelines directory missing")
        return
    for name in sorted(os.listdir(templates)):
        if not name.endswith(".yml"):
            continue
        pipeline = load_yaml(os.path.join(templates, name))
        ids = [step.get("id") for step in pipeline.get("steps", [])]
        if len(ids) != len(set(ids)):
            fail(f"pipeline {name}: duplicate step ids")
        for step in pipeline.get("steps", []):
            for dep in step.get("depends_on", []) or []:
                if dep not in ids:
                    fail(f"pipeline {name}: step {step.get('id')} depends on unknown step {dep}")
        ok(f"pipeline template {name}: {len(ids)} steps")


def check_golden():
    golden_dir = os.path.join(ROOT, "mock-data", "golden")
    for tenant in ("acme", "retail"):
        path = os.path.join(golden_dir, f"{tenant}.movement.json")
        if not os.path.isfile(path):
            fail(f"golden: missing mock-data/golden/{tenant}.movement.json")
            continue
        try:
            with open(path, "r", encoding="utf-8") as f:
                result = json.load(f)
        except Exception as error:  # noqa: BLE001
            fail(f"golden {tenant}: invalid JSON: {error}")
            continue
        if result.get("anchor") != "2026-10" or result.get("base") != "2026-09":
            fail(f"golden {tenant}: unexpected anchor/base")
        if result.get("status") != "ok":
            fail(f"golden {tenant}: status is {result.get('status')}")
        if len({leaf.get("label") for leaf in result.get("leafs", [])}) != 7:
            fail(f"golden {tenant}: expected 7 movement labels")
        if any(not item.get("ok") for item in result.get("quality", {}).get("closure", [])):
            fail(f"golden {tenant}: closure check failed")
        ok(f"golden {tenant}: anchor {result['anchor']}, 7 labels, closure ok")


def check_mock_data():
    with open(os.path.join(ROOT, "mock-data", "sources.yml"), "r", encoding="utf-8") as f:
        sources = yaml.safe_load(f)
    for tenant_entry in sources["tenants"]:
        tenant = tenant_entry["id"]
        source = tenant_entry["sources"][0]
        csv_path = os.path.join(ROOT, "mock-data", source["file"])
        profile_path = os.path.join(ROOT, "mock-data", tenant_entry["profile"])
        contracts_path = os.path.join(ROOT, "mock-data", tenant_entry["contracts"])
        with open(csv_path, "r", encoding="utf-8", newline="") as f:
            reader = csv.DictReader(f)
            header = reader.fieldnames or []
            rows = list(reader)
        if len(rows) != source["rows"]:
            fail(f"{tenant}: sources.yml rows={source['rows']} but CSV has {len(rows)}")
        with open(profile_path, "r", encoding="utf-8") as f:
            profile = yaml.safe_load(f)
        if profile.get("tenant") != tenant:
            fail(f"{tenant}: profile tenant mismatch")
        if profile["source"]["period_field"] not in header:
            fail(f"{tenant}: period_field {profile['source']['period_field']} not in CSV header")
        dims = {dim["id"]: dim for dim in profile["dimensions"]}
        for dim_id, dim in dims.items():
            if "field" in dim and dim["field"] not in header:
                fail(f"{tenant}: dimension {dim_id} field {dim['field']} not in CSV header")
            for part in dim.get("concat", []):
                if part in header:
                    continue
                # literal separator is allowed; a missing identifier-looking token is not
                if re.match(r"^[a-z][a-z0-9_]*$", part):
                    fail(f"{tenant}: dimension {dim_id} concat field {part} not in CSV header")
        # segments mapping coverage
        seg_key = profile["segments"]["key"]
        key_field = dims[seg_key]["field"]
        mapped = set()
        for values in profile["segments"]["mapping"].values():
            mapped.update(values)
        if profile["segments"]["unmapped"] == "fail":
            for row in rows:
                if row[key_field] not in mapped:
                    fail(f"{tenant}: unmapped segment value {row[key_field]!r} with unmapped: fail")
                    break
        for seg_id in profile["segments"]["mapping"]:
            if seg_id not in profile["segments"]["paths"]:
                fail(f"{tenant}: segment {seg_id} has no path")
        for seg_id, path in profile["segments"]["paths"].items():
            for step in path["steps"]:
                if step not in dims:
                    fail(f"{tenant}: path step {step} is not a declared dimension")
        with open(contracts_path, "r", encoding="utf-8") as f:
            contracts = yaml.safe_load(f)
        if contracts.get("tenant") != tenant:
            fail(f"{tenant}: contracts tenant mismatch")
        for contract in contracts["contracts"]:
            for flt in contract.get("filters", []):
                column = flt.split("=")[0].strip()
                if column not in header:
                    fail(f"{tenant}: filter column {column} not in CSV header")
        expected = tenant_entry["expected"]
        if expected.get("anchor") != "2026-10" or expected.get("base") != "2026-09":
            fail(f"{tenant}: unexpected expected anchor/base")
        ok(f"mock-data {tenant}: {len(rows)} rows, {len(dims)} dimensions, {len(contracts['contracts'])} contracts")


def check_js_syntax():
    targets = []
    for root_dir in (PACKAGES, os.path.join(ROOT, "tests")):
        for base, _dirs, files in os.walk(root_dir):
            for name in files:
                if name.endswith((".js", ".mjs")):
                    targets.append(os.path.join(base, name))
    for path in sorted(targets):
        result = subprocess.run(["node", "--check", path], capture_output=True, text=True)
        if result.returncode != 0:
            fail(f"node --check failed for {os.path.relpath(path, ROOT)}: {result.stderr.strip()}")
    ok(f"node --check ({len(targets)} files)")


def main():
    names = sorted(os.listdir(PACKAGES))
    for name in names:
        pkg_dir = os.path.join(PACKAGES, name)
        if os.path.isdir(pkg_dir):
            manifest = check_manifest(pkg_dir)
            if manifest:
                ok(f"manifest {manifest['name']}")
    check_bundle_patch()
    check_tool_names()
    check_pipeline_templates()
    check_mock_data()
    check_golden()
    check_js_syntax()
    if FAILURES:
        print(f"\n{len(FAILURES)} check(s) failed", file=sys.stderr)
        return 1
    print("OK: repository checks passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
