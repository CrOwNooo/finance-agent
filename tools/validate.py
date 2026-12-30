#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Zero-dependency JSON Schema (subset) validator and repo schema check.

Validates the synthetic mock-data profiles and metric contracts against the
machine-readable schemas in packages/core/schemas/.

Usage:
    python3 tools/validate.py                      # default repo checks
    python3 tools/validate.py --schema movement-profile.schema.json FILE...
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys

import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCHEMA_DIR = os.path.join(ROOT, "packages", "core", "schemas")

TYPE_MAP = {
    "object": dict,
    "array": list,
    "string": str,
    "integer": int,
    "number": (int, float),
    "boolean": bool,
    "null": type(None),
}


def type_ok(value, expected):
    if isinstance(expected, list):
        return any(type_ok(value, item) for item in expected)
    py = TYPE_MAP[expected]
    if expected in ("integer", "number") and isinstance(value, bool):
        return False
    return isinstance(value, py)


def resolve_ref(root_schema, ref):
    if not ref.startswith("#/"):
        raise ValueError(f"unsupported $ref: {ref}")
    node = root_schema
    for part in ref[2:].split("/"):
        node = node[part]
    return node


def validate(value, schema, root_schema, path="$"):
    errors = []
    if "$ref" in schema:
        return validate(value, resolve_ref(root_schema, schema["$ref"]), root_schema, path)
    if "type" in schema and not type_ok(value, schema["type"]):
        return [f"{path}: expected type {schema['type']}, got {type(value).__name__}"]
    if "const" in schema and value != schema["const"]:
        errors.append(f"{path}: expected const {schema['const']!r}, got {value!r}")
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{path}: value {value!r} not in enum {schema['enum']}")
    if isinstance(value, str):
        if "minLength" in schema and len(value) < schema["minLength"]:
            errors.append(f"{path}: shorter than minLength {schema['minLength']}")
        if "pattern" in schema and not re.search(schema["pattern"], value):
            errors.append(f"{path}: does not match pattern {schema['pattern']!r}")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "minimum" in schema and value < schema["minimum"]:
            errors.append(f"{path}: {value} < minimum {schema['minimum']}")
        if "maximum" in schema and value > schema["maximum"]:
            errors.append(f"{path}: {value} > maximum {schema['maximum']}")
    if isinstance(value, dict):
        for key in schema.get("required", []):
            if key not in value:
                errors.append(f"{path}: missing required property {key!r}")
        props = schema.get("properties", {})
        for key, member in value.items():
            if key in props:
                errors.extend(validate(member, props[key], root_schema, f"{path}.{key}"))
            else:
                extra = schema.get("additionalProperties", True)
                if extra is False:
                    errors.append(f"{path}: unexpected property {key!r}")
                elif isinstance(extra, dict):
                    errors.extend(validate(member, extra, root_schema, f"{path}.{key}"))
    if isinstance(value, list):
        if "minItems" in schema and len(value) < schema["minItems"]:
            errors.append(f"{path}: fewer than minItems {schema['minItems']}")
        if "items" in schema:
            for index, item in enumerate(value):
                errors.extend(validate(item, schema["items"], root_schema, f"{path}[{index}]"))
    for sub in schema.get("allOf", []):
        errors.extend(validate(value, sub, root_schema, path))
    if "anyOf" in schema:
        if not any(not validate(value, sub, root_schema, path) for sub in schema["anyOf"]):
            errors.append(f"{path}: does not match anyOf")
    if "oneOf" in schema:
        matches = sum(1 for sub in schema["oneOf"] if not validate(value, sub, root_schema, path))
        if matches != 1:
            errors.append(f"{path}: matched {matches} oneOf branches (expected exactly 1)")
    return errors


def load_schema(name):
    path = os.path.join(SCHEMA_DIR, name)
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def validate_file(schema_name, file_path):
    schema = load_schema(schema_name)
    with open(file_path, "r", encoding="utf-8") as f:
        if file_path.endswith(".json"):
            value = json.load(f)
        else:
            value = yaml.safe_load(f)
    return validate(value, schema, schema, "$")


def negative_checks():
    """Schema negative tests: mutated inputs must be rejected."""
    failures = []
    profile_path = os.path.join(ROOT, "mock-data", "profiles", "acme.yml")
    schema = load_schema("movement-profile.schema.json")
    with open(profile_path, "r", encoding="utf-8") as f:
        base = yaml.safe_load(f)
    import copy

    def expect_fail(label, mutate):
        value = copy.deepcopy(base)
        mutate(value)
        errors = validate(value, schema, schema, "$")
        if not errors:
            failures.append(f"negative check '{label}' was not rejected")
        else:
            print(f"ok: negative check '{label}' rejected ({errors[0]})")

    expect_fail("missing tenant", lambda v: v.pop("tenant"))
    expect_fail("wrong schema_version type", lambda v: v.__setitem__("schema_version", "1"))
    expect_fail("unknown window type", lambda v: v["comparison"]["windows"][0].__setitem__("type", "bogus"))
    expect_fail("dimension without field/concat", lambda v: v["dimensions"][0].pop("field"))
    expect_fail("missing thresholds block", lambda v: v.pop("thresholds"))

    contracts_schema = load_schema("metric-contract.schema.json")
    contracts_path = os.path.join(ROOT, "mock-data", "acme", "metric-contracts.yml")
    with open(contracts_path, "r", encoding="utf-8") as f:
        contracts_base = yaml.safe_load(f)
    bad = copy.deepcopy(contracts_base)
    bad["contracts"][0].pop("definition")
    errors = validate(bad, contracts_schema, contracts_schema, "$")
    if not errors:
        failures.append("negative check 'contract without definition' was not rejected")
    else:
        print(f"ok: negative check 'contract without definition' rejected ({errors[0]})")
    return failures


def default_checks():
    failures = []
    failures.extend(negative_checks())
    # 1. every schema is valid JSON
    for name in sorted(os.listdir(SCHEMA_DIR)):
        if name.endswith(".schema.json"):
            try:
                load_schema(name)
            except Exception as error:  # noqa: BLE001
                failures.append(f"schema {name}: {error}")

    # 2. mock-data profiles + contracts
    targets = []
    profiles = os.path.join(ROOT, "mock-data", "profiles")
    for name in sorted(os.listdir(profiles)):
        if name.endswith(".yml"):
            targets.append(("movement-profile.schema.json", os.path.join(profiles, name)))
    for tenant in ("acme", "retail"):
        contracts = os.path.join(ROOT, "mock-data", tenant, "metric-contracts.yml")
        targets.append(("metric-contract.schema.json", contracts))
    for schema_name, path in targets:
        errors = validate_file(schema_name, path)
        rel = os.path.relpath(path, ROOT)
        if errors:
            failures.extend(f"{rel}: {error}" for error in errors)
        else:
            print(f"ok: {rel} against {schema_name}")

    if failures:
        for failure in failures:
            print(f"FAIL: {failure}", file=sys.stderr)
        return 1
    print("OK: schemas and mock-data valid")
    return 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--schema")
    parser.add_argument("files", nargs="*")
    args = parser.parse_args()
    if args.schema:
        if not args.files:
            parser.error("--schema requires at least one file")
        failed = False
        for path in args.files:
            errors = validate_file(args.schema, path)
            if errors:
                failed = True
                for error in errors:
                    print(f"FAIL: {path}: {error}", file=sys.stderr)
            else:
                print(f"ok: {path}")
        return 1 if failed else 0
    return default_checks()


if __name__ == "__main__":
    raise SystemExit(main())
