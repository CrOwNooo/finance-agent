#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Keyword residual scan for open-source release.

Fails when production field names, real product categories, real brand names or
legacy implementation identifiers remain anywhere in the repository.

Usage:
    python3 tools/scan_leaks.py [--root DIR] [--list-terms]
"""
from __future__ import annotations

import argparse
import os
import sys

# Terms below are the production identifiers that must never ship. They are
# grouped so reviewers can extend the blocklist without touching scan logic.
TERMS = {
    "field": [
        "customer_settle_operation_time", "cli_redundance_label", "cus_detail_type",
        "sup_redundance_label", "sup_detail_type", "fw_region_en", "fw_byywx_cn",
        "client_agreement_code", "limo_pickupcityname", "limo_dropoffcityname",
        "limo_carlevel", "lifestyles_product_level1", "lifestyles_product_level3",
        "cus_product_type_name", "cus_service_num", "customer_settle_amount_tax_usd",
        "supplier_settle_amount_tax_usd", "abroad_site_type", "cus_network_name",
    ],
    "category": [
        "国际休息室", "单次休息室", "国际快速安检", "嘉宾服务", "贵宾服务", "速通服务",
        "高铁餐食", "礼宾车", "市内约车", "跨城用车", "车生态辅营产品", "微信立减金",
        "健康卡券", "会籍费", "冠名", "出行特权卡", "系统开发及运维", "线下活动",
        "场景营销", "礼宾秘书", "Multi-Purpose Voucher",
    ],
    "brand": ["银联", "微信支付", "支付宝", "Visa", "Mastercard", "Amex"],
    "legacy": [
        "fv4_fetch", "fv4_groups", "fv5_paths", "fv6_enrich", "fv6_conclusions",
        "fv7_gm_paths",
    ],
    "location": ["上海虹桥", "北京首都", "香港机场", "新加坡樟宜"],
}

EXCLUDE_DIRS = {".git", "node_modules", "__pycache__", ".venv", "dist", "coverage"}
EXCLUDE_FILES = {os.path.abspath(__file__)}
TEXT_SUFFIXES = {
    ".md", ".yml", ".yaml", ".json", ".jsonl", ".csv", ".py", ".mjs", ".js", ".ts",
    ".txt", ".html", ".css", ".svg", ".sh", ".toml", "",
}


def iter_files(root: str):
    for base, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if d not in EXCLUDE_DIRS]
        for name in files:
            path = os.path.join(base, name)
            if os.path.abspath(path) in EXCLUDE_FILES:
                continue
            _, ext = os.path.splitext(name)
            if ext.lower() in TEXT_SUFFIXES:
                yield path


def scan(root: str):
    flat = [(group, term) for group, terms in TERMS.items() for term in terms]
    hits = []
    for path in iter_files(root):
        try:
            with open(path, "r", encoding="utf-8") as f:
                for lineno, line in enumerate(f, 1):
                    for group, term in flat:
                        if term in line:
                            hits.append((os.path.relpath(path, root), lineno, group, term, line.strip()[:160]))
        except (UnicodeDecodeError, OSError):
            continue
    return hits


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    parser.add_argument("--list-terms", action="store_true")
    args = parser.parse_args()
    if args.list_terms:
        for group, terms in TERMS.items():
            print(f"{group}: {', '.join(terms)}")
        return 0
    hits = scan(args.root)
    for rel, lineno, group, term, snippet in hits:
        print(f"{rel}:{lineno}: [{group}] {term} :: {snippet}")
    if hits:
        print(f"\nFAIL: {len(hits)} residual production term(s) found", file=sys.stderr)
        return 1
    print("OK: no residual production terms")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
