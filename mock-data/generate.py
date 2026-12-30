#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
生成财务移动分析（Movement Analysis）演示用 mock 数据源。

输出（全部确定性、seed 固定）：
  mock-data/acme/settle_detail.csv         租户 A：结算明细（虚构字段名）
  mock-data/acme/metric-contracts.yml      租户 A：指标契约
  mock-data/retail/store_sales.csv         租户 B：门店销售明细（不同维度体系）
  mock-data/retail/metric-contracts.yml    租户 B：指标契约
  mock-data/profiles/acme.yml              租户 A：movement profile
  mock-data/profiles/retail.yml            租户 B：movement profile
  mock-data/sources.yml                    数据源清单
  mock-data/README.md                      说明

故意埋入的边界数据（用于验收内核守卫与降级）：
  - 2026-11 仅生成月初少量数据（收入环比 < 80%，验证完整月锚点应落回 2026-10）
  - 负收入冲正行（不得被 rev>0 过滤）
  - 无成本行（2026-10，GM=100%，DQ）
  - 零收入有成本行（标签「无收入」+ zero_adj）
  - 基期为 0 / 本期为 0（标签「收入基数异常」）
  - 其他变化（2026-09 与 2026-10 收入、毛利率完全相等）
  - 维度缺失值（空串，按 null_label 归一）
  - 过滤行（revenue_row_status='取消' / revenue_row_type='refund' / record_status='作废'）
  - 脏日期（2001-01-01 / 2525-12-31，必须被时间上下界排除）
"""
import csv
import os
import random
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.abspath(__file__))
rnd = random.Random(20261228)

MONTHS = []
y, m = 2025, 1
while (y, m) <= (2026, 11):
    MONTHS.append(f"{y}-{m:02d}")
    m += 1
    if m == 13:
        y, m = y + 1, 1

SEASON = {1: 0.95, 2: 0.85, 3: 1.00, 4: 1.02, 5: 1.03, 6: 1.00,
          7: 1.05, 8: 1.00, 9: 0.97, 10: 1.03, 11: 1.00, 12: 1.10}


def month_idx(ym):
    y, m = int(ym[:4]), int(ym[5:7])
    return (y - 2025) * 12 + (m - 1)


def month_last_day(ym):
    y, m = int(ym[:4]), int(ym[5:7])
    nxt = date(y + 1, 1, 1) if m == 12 else date(y, m + 1, 1)
    return nxt - timedelta(days=1)


def rand_date(ym, day_cap=None):
    last = month_last_day(ym)
    if day_cap:
        last = min(last, date(last.year, last.month, day_cap))
    start = date(last.year, last.month, 1)
    delta = (last - start).days
    return (start + timedelta(days=rnd.randint(0, max(0, delta)))).isoformat()


def write_csv(path, header, rows):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)
    return len(rows)


def write_text(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


# ══════════════════════════════════════════════════════════════════
# 租户 A：acme（结算明细，虚构字段名，USD 不含税）
# ══════════════════════════════════════════════════════════════════
ACME_HEADER = [
    "order_code", "settle_date", "region_code", "business_line",
    "client_name", "product_name", "site_type", "site_name",
    "network_code", "city_tier", "origin_city", "destination_city",
    "vehicle_class", "category_l1", "category_l3",
    "contract_code", "service_units", "revenue_usd",
    "cost_usd", "revenue_row_status", "revenue_row_type",
    "cost_row_status", "cost_row_type",
]

A_PRODUCTS = ("云端候机厅", "单次候机厅", "快速通道", "嘉宾接待",
              "尊享接待", "优先通行", "列车餐食")
B_PRODUCTS = ("专车接送", "城市快车", "包车出行", "跨城接送", "车联增值")
C_PRODUCTS = ("电子券", "支付立减", "通用礼券", "精选好物",
              "健康权益", "健康体检", "酒店住宿", "演出票务")
D1_PRODUCTS = ("会籍服务费", "品牌联名", "年度会员", "出行权益卡")
D2_PRODUCTS = ("系统运维服务", "主题活动", "营销场景")
D3_PRODUCTS = ("出行管家", "权益礼包", "其他服务")

PRODUCT_GROUP = {}
for _g, _ps in (("A", A_PRODUCTS), ("B", B_PRODUCTS), ("C", C_PRODUCTS),
                ("D1", D1_PRODUCTS), ("D2", D2_PRODUCTS), ("D3", D3_PRODUCTS)):
    for _p in _ps:
        PRODUCT_GROUP[_p] = _g

ACME_CLIENTS = [
    # (region, business_line, client, [products])
    ("China", "云联", "客户甲", ["云端候机厅", "单次候机厅", "酒店住宿"]),
    ("China", "云联", "客户乙", ["专车接送", "城市快车"]),
    ("China", "信付", "客户丙", ["电子券", "支付立减", "演出票务"]),
    ("China", "易付", "客户丁", ["快速通道", "嘉宾接待"]),
    ("APAC", "Nova APAC", "客户戊", ["云端候机厅", "尊享接待", "优先通行"]),
    ("APAC", "Orion APAC", "客户己", ["跨城接送", "包车出行", "车联增值"]),
    ("EMEA", "Nova EMEA", "客户庚", ["云端候机厅", "酒店住宿", "会籍服务费"]),
    ("EMEA", "Nova EMEA", "客户辛", ["列车餐食", "演出票务"]),
    ("EMEA", "Orion EMEA", "客户壬", ["年度会员", "品牌联名"]),
    ("EMEA", "Zephyr", "客户癸", ["系统运维服务", "主题活动", "营销场景"]),
    ("Americas", "Nova Americas", "客户子", ["出行管家", "权益礼包", "其他服务"]),
    ("Americas", "Axis", "客户丑", ["精选好物", "健康权益", "健康体检"]),
]

SCENARIOS = ["同步改善", "双降", "盈利压力", "收入收缩但毛利增加",
             "其他变化", "基数异常新签", "基数异常终止", "无收入"]

SITE_COMBOS = [
    ("境内", "星港枢纽T2", "N0101"), ("境内", "北辰枢纽T3", "N0102"),
    ("境外机场", "南湾机场T1", "N0201"), ("境外机场", "碧海机场T3", "N0202"),
    ("轨道枢纽", "星港站", "N0301"), ("", "", "N0999"),
]
CITY_COMBOS = [
    ("星洲", "星港", "澜城", "舒适型", "N0401"),
    ("星洲", "北辰", "津门", "商务型", "N0402"),
    ("云洲", "新港", "海港", "豪华型", "N0403"),
    ("雾洲", "雾港", "北湾", "舒适型", "N0404"),
    ("碧洲", "碧城", "山城", "商务型", "N0405"),
]
LIFE_COMBOS = [
    ("健康", "健康体检", "N0501"), ("健康", "在线问诊", "N0502"),
    ("生活", "精选好物", "N0503"), ("生活", "家政服务", "N0504"),
    ("出行", "演出票务", "N0505"), ("出行", "eSIM", "N0506"),
    ("住宿", "酒店住宿", "N0507"), ("住宿", "高端酒店", "N0508"),
    ("", "", "N0599"),
]


def acme_cost_expr(gm):
    return 1.0 - gm


def gen_acme():
    rows = []
    order_seq = [0]

    def new_order(ym):
        order_seq[0] += 1
        return f"ORD-{ym.replace('-', '')}-{order_seq[0]:05d}"

    def add_row(**kw):
        rows.append([
            kw.get("order_code", ""), kw["date"], kw["region"], kw["bl"],
            kw["client"], kw["product"], kw.get("site_type", ""),
            kw.get("site", ""), kw.get("network", ""), kw.get("city_tier", ""),
            kw.get("pcity", ""), kw.get("dcity", ""), kw.get("carlevel", ""),
            kw.get("l1", ""), kw.get("l3", ""), kw.get("agreement", ""),
            kw.get("qty", 0), f"{kw.get('rev', 0):.2f}", f"{kw.get('cost', 0):.2f}",
            kw.get("cli_label", "正常"), kw.get("cli_type", "normal"),
            kw.get("sup_label", "正常"), kw.get("sup_type", "normal"),
        ])

    unit_idx = 0
    for region, bl, client, products in ACME_CLIENTS:
        for product in products:
            scenario = SCENARIOS[unit_idx % len(SCENARIOS)]
            if product == "营销场景":
                scenario = "无收入"
            if product == "品牌联名":
                scenario = "基数异常终止"
            if product == "主题活动":
                scenario = "基数异常新签"
            unit_idx += 1
            group = PRODUCT_GROUP[product]
            base_rev = rnd.uniform(60_000, 2_200_000)
            gm_base = rnd.uniform(0.06, 0.22)
            price = rnd.uniform(12, 160) if group in ("A", "B", "C", "D3") else 0.0
            agreement = f"AGR-{client[-1]}-{unit_idx:02d}"
            fixed_weights = [0.38, 0.34, 0.28]

            for ym in MONTHS:
                idx = month_idx(ym)
                year = int(ym[:4])
                mon = int(ym[5:7])
                season = SEASON[mon]
                if year == 2025:
                    rev_norm = base_rev * 0.80 * (1.05 ** (idx / 12.0)) * season
                    gm = gm_base
                else:
                    rev_norm = base_rev * (1.05 ** (idx / 12.0)) * season
                    gm = gm_base + 0.03

                # 2026-11 只保留月初少量数据（<80% → 判未落完）
                partial = (ym == "2026-11")
                if partial:
                    rev_norm *= 0.08

                rev_target, gm_target = rev_norm, gm
                if ym == "2026-09":
                    ref_rev = base_rev * (1.05 ** (idx / 12.0)) * season
                    ref_gm = gm_base + 0.03
                    if scenario == "基数异常新签":
                        rev_target, gm_target = 0.0, None
                    elif scenario == "无收入":
                        rev_target, gm_target = 0.0, None
                    elif scenario == "其他变化":
                        rev_target, gm_target = round(ref_rev, 2), ref_gm
                    else:
                        rev_target, gm_target = round(ref_rev, 2), ref_gm
                elif ym == "2026-10":
                    idx9 = month_idx("2026-09")
                    ref_rev = base_rev * (1.05 ** (idx9 / 12.0)) * SEASON[9]
                    ref_gm = gm_base + 0.03
                    if scenario == "同步改善":
                        rev_target, gm_target = ref_rev * 1.20, ref_gm + 0.02
                    elif scenario == "双降":
                        rev_target, gm_target = ref_rev * 0.80, ref_gm - 0.03
                    elif scenario == "盈利压力":
                        rev_target, gm_target = ref_rev * 1.25, ref_gm - 0.025
                    elif scenario == "收入收缩但毛利增加":
                        rev_target, gm_target = ref_rev * 0.85, ref_gm + 0.03
                    elif scenario == "其他变化":
                        rev_target, gm_target = round(ref_rev, 2), ref_gm
                    elif scenario == "基数异常新签":
                        rev_target, gm_target = ref_rev * 1.10, ref_gm
                    elif scenario == "基数异常终止":
                        rev_target, gm_target = 0.0, None
                    elif scenario == "无收入":
                        rev_target, gm_target = 0.0, None
                elif scenario == "无收入":
                    rev_target, gm_target = 0.0, None

                if scenario == "无收入":
                    # 两期均无收入，但每月保留一笔成本行（零收入成本）
                    add_row(date=rand_date(ym, 10 if partial else None), region=region, bl=bl,
                            client=client, product=product,
                            agreement=agreement if group in ("D1", "D2") else "",
                            order_code=new_order(ym) if group == "D2" else "",
                            qty=0, rev=0.0, cost=rnd.uniform(4_000, 9_000))
                    continue

                if rev_target <= 0:
                    continue

                # 行拆分
                if group == "A":
                    n_rows = 3
                elif group == "B":
                    n_rows = 3
                elif group == "C":
                    n_rows = 2
                elif group == "D1":
                    n_rows = 2
                elif group == "D2":
                    n_rows = 2
                else:
                    n_rows = 2

                if scenario == "其他变化" and ym in ("2026-09", "2026-10"):
                    weights = fixed_weights[:n_rows]
                    weights = [w / sum(weights) for w in weights]
                    noise = [1.0] * n_rows
                else:
                    raw_w = [rnd.uniform(0.2, 0.5) for _ in range(n_rows)]
                    weights = [w / sum(raw_w) for w in raw_w]
                    noise = [rnd.uniform(0.97, 1.03) for _ in range(n_rows)]

                total_cost = rev_target * (1.0 - gm_target) if gm_target is not None else 0.0
                cost_parts = [total_cost * w * nz for w, nz in zip(weights, noise)]
                scale_c = total_cost / sum(cost_parts) if sum(cost_parts) else 0.0
                cost_parts = [c * scale_c for c in cost_parts]

                for j in range(n_rows):
                    rev_row = rev_target * weights[j]
                    cost_row = cost_parts[j]
                    qty = 0
                    if group in ("A", "B", "C", "D3") and price > 0:
                        qty = max(1, int(round(rev_row / price)))
                        rev_row = qty * price  # 收入与数量保持单价一致
                    kw = dict(date=rand_date(ym, 5 if partial else None),
                              region=region, bl=bl, client=client, product=product,
                              qty=qty, rev=rev_row, cost=cost_row)
                    if group == "A":
                        st, site, net = SITE_COMBOS[(unit_idx + j) % len(SITE_COMBOS)]
                        kw.update(site_type=st, site=site, network=net)
                    elif group == "B":
                        city_tier, pc, dc, lvl, net = CITY_COMBOS[(unit_idx + j) % len(CITY_COMBOS)]
                        kw.update(city_tier=city_tier, pcity=pc, dcity=dc, carlevel=lvl, network=net)
                    elif group == "C":
                        l1, l3, net = LIFE_COMBOS[(unit_idx + j) % len(LIFE_COMBOS)]
                        kw.update(l1=l1, l3=l3, network=net)
                    elif group in ("D1", "D2"):
                        kw.update(agreement=agreement, network=f"N06{unit_idx % 9:02d}")
                        if group == "D2":
                            kw.update(order_code=new_order(ym))
                    else:
                        kw.update(network=f"N07{unit_idx % 9:02d}")
                        kw.update(order_code=new_order(ym))
                    add_row(**kw)

    # ── 埋入边界数据 ────────────────────────────────────────────
    # 1) 负收入冲正行：客户甲 / 单次候机厅 / 2026-10
    add_row(date="2026-10-18", region="China", bl="云联", client="客户甲",
            product="单次候机厅", site_type="境内", site="星港枢纽T2", network="N0101",
            order_code=new_order("2026-10"), qty=-120, rev=-2_400.00, cost=-1_800.00)
    # 2) 无成本行（GM=100%）：客户戊 / 尊享接待 / 2026-10 全部行成本置 0
    for r in rows:
        if (r[1].startswith("2026-10") and r[4] == "客户戊" and r[5] == "尊享接待"):
            r[18] = "0.00"
    # 3) 过滤行：取消 / refund（应被指标契约过滤）
    for ym in ("2026-09", "2026-10", "2025-10"):
        add_row(date=rand_date(ym), region="China", bl="云联", client="客户甲",
                product="云端候机厅", site_type="境内", site="星港枢纽T2", network="N0101",
                order_code=new_order(ym), qty=500, rev=9_900_000.00, cost=8_000_000.00,
                cli_label="取消", sup_label="取消")
        add_row(date=rand_date(ym), region="China", bl="信付", client="客户丙",
                product="电子券", l1="生活", l3="精选好物", network="N0503",
                order_code=new_order(ym), qty=300, rev=7_700_000.00, cost=6_000_000.00,
                cli_type="refund", sup_type="refund")
        add_row(date=rand_date(ym), region="APAC", bl="Nova APAC", client="客户戊",
                product="云端候机厅", site_type="境外机场", site="南湾机场T1", network="N0201",
                order_code=new_order(ym), qty=0, rev=0.0, cost=4_000_000.00,
                sup_label="取消")
    # 4) 脏日期（必须被时间上下界排除）
    for bad in ("2001-01-15", "2525-12-31"):
        add_row(date=bad, region="China", bl="云联", client="客户甲",
                product="云端候机厅", site_type="境内", site="星港枢纽T2", network="N0101",
                order_code=new_order("2026-10"), qty=999, rev=9_999_999.00, cost=1_000.00)
    # 5) 维度缺失值（空串）行
    add_row(date="2026-10-12", region="China", bl="云联", client="客户乙",
            product="专车接送", city_tier="", pcity="", dcity="", carlevel="",
            network="", order_code=new_order("2026-10"),
            qty=80, rev=12_000.00, cost=9_000.00)
    add_row(date="2026-09-12", region="China", bl="云联", client="客户乙",
            product="专车接送", city_tier="", pcity="", dcity="", carlevel="",
            network="", order_code=new_order("2026-09"),
            qty=75, rev=11_500.00, cost=8_800.00)

    out = os.path.join(ROOT, "acme", "settle_detail.csv")
    n = write_csv(out, ACME_HEADER, rows)
    print(f"[acme] settle_detail.csv {n} rows")
    return n


# ══════════════════════════════════════════════════════════════════
# 租户 B：retail（门店销售，完全不同维度体系，CNY）
# ══════════════════════════════════════════════════════════════════
RETAIL_HEADER = [
    "order_id", "sale_date", "channel", "region", "city", "store_name",
    "store_type", "category", "subcategory", "sku_name", "supplier_name",
    "units_sold", "net_revenue_cny", "cogs_cny", "is_return", "record_status",
]

RETAIL_STORES = [
    ("华东", "上海", "上海旗舰店", "旗舰店", "线下"),
    ("华东", "上海", "上海社区店", "社区店", "线下"),
    ("华东", "杭州", "杭州标准店", "标准店", "线下"),
    ("华南", "广州", "广州旗舰店", "旗舰店", "线下"),
    ("华南", "深圳", "深圳标准店", "标准店", "线下"),
    ("华南", "厦门", "厦门加盟店", "加盟店", "线下"),
    ("华北", "北京", "北京旗舰店", "旗舰店", "线下"),
    ("华北", "北京", "北京社区店", "社区店", "线下"),
    ("华北", "天津", "天津加盟店", "加盟店", "线下"),
    ("西南", "成都", "成都旗舰店", "旗舰店", "线下"),
    ("西南", "重庆", "重庆标准店", "标准店", "线下"),
    ("西南", "昆明", "昆明加盟店", "加盟店", "线下"),
]
RETAIL_CATEGORIES = {
    "食品": ["生鲜", "零食"],
    "日用": ["清洁", "纸品"],
    "家电": ["小家电", "大家电"],
    "服饰": ["男装", "女装"],
}
RETAIL_SUPPLIERS = {
    "食品": ["鲜达供应链", "禾丰食品"],
    "日用": ["洁净日化", "优品纸业"],
    "家电": ["智家电器", "恒力电子"],
    "服饰": ["云裳服饰", "尚品制衣"],
}
RETAIL_PRODUCTS = {
    "生鲜": [("鲜奶", 12), ("鸡蛋", 18), ("苹果", 9)],
    "零食": [("坚果礼盒", 68), ("薯片", 8), ("饼干", 15)],
    "清洁": [("洗衣液", 35), ("清洁喷雾", 28), ("洗洁精", 16)],
    "纸品": [("抽纸", 22), ("卷纸", 19), ("湿巾", 15)],
    "小家电": [("空气炸锅", 299), ("电水壶", 129), ("榨汁机", 199)],
    "大家电": [("电饭煲", 399), ("扫地机", 1299), ("冰箱", 2999)],
    "男装": [("衬衫", 159), ("卫衣", 199), ("夹克", 399)],
    "女装": [("连衣裙", 329), ("羽绒服", 599), ("针织衫", 259)],
}


def gen_retail():
    rows = []
    seq = [0]

    def new_order(ym):
        seq[0] += 1
        return f"R-{ym.replace('-', '')}-{seq[0]:05d}"

    def add_row(**kw):
        rows.append([
            kw.get("order_id", ""), kw["date"], kw["channel"], kw["region"],
            kw["city"], kw["store"], kw["store_type"], kw["category"],
            kw.get("subcategory", ""), kw.get("sku", ""), kw.get("supplier", ""),
            kw.get("qty", 0), f"{kw.get('rev', 0):.2f}", f"{kw.get('cogs', 0):.2f}",
            kw.get("is_return", "0"), kw.get("status", "正常"),
        ])

    unit_idx = 0
    for region, city, store, store_type, channel in RETAIL_STORES:
        cats = ["食品", "日用", "家电", "服饰"][(unit_idx % 3):(unit_idx % 3) + 2]
        if len(cats) < 2:
            cats = ["食品", "日用"]
        for category in cats:
            scenario = SCENARIOS[unit_idx % len(SCENARIOS)]
            if store == "成都旗舰店" and category == "食品":
                scenario = "无收入"
            unit_idx += 1
            base_rev = rnd.uniform(30_000, 480_000)
            gm_base = rnd.uniform(0.12, 0.35)
            subs = RETAIL_CATEGORIES[category]
            sup = RETAIL_SUPPLIERS[category][0]
            fixed_w = [0.55, 0.45]

            for ym in MONTHS:
                idx = month_idx(ym)
                year = int(ym[:4])
                mon = int(ym[5:7])
                season = SEASON[mon]
                if year == 2025:
                    rev_norm = base_rev * 0.82 * (1.06 ** (idx / 12.0)) * season
                    gm = gm_base
                else:
                    rev_norm = base_rev * (1.06 ** (idx / 12.0)) * season
                    gm = gm_base + 0.025

                partial = (ym == "2026-11")
                if partial:
                    rev_norm *= 0.08

                rev_target, gm_target = rev_norm, gm
                if ym == "2026-09":
                    ref_rev = base_rev * (1.06 ** (idx / 12.0)) * season
                    ref_gm = gm_base + 0.025
                    if scenario in ("基数异常新签", "无收入"):
                        rev_target, gm_target = 0.0, None
                    else:
                        rev_target, gm_target = round(ref_rev, 2), ref_gm
                elif ym == "2026-10":
                    idx9 = month_idx("2026-09")
                    ref_rev = base_rev * (1.06 ** (idx9 / 12.0)) * SEASON[9]
                    ref_gm = gm_base + 0.025
                    if scenario == "同步改善":
                        rev_target, gm_target = ref_rev * 1.18, ref_gm + 0.02
                    elif scenario == "双降":
                        rev_target, gm_target = ref_rev * 0.82, ref_gm - 0.03
                    elif scenario == "盈利压力":
                        rev_target, gm_target = ref_rev * 1.22, ref_gm - 0.025
                    elif scenario == "收入收缩但毛利增加":
                        rev_target, gm_target = ref_rev * 0.86, ref_gm + 0.03
                    elif scenario == "其他变化":
                        rev_target, gm_target = round(ref_rev, 2), ref_gm
                    elif scenario == "基数异常新签":
                        rev_target, gm_target = ref_rev * 1.10, ref_gm
                    elif scenario == "基数异常终止":
                        rev_target, gm_target = 0.0, None
                    elif scenario == "无收入":
                        rev_target, gm_target = 0.0, None
                elif scenario == "无收入":
                    rev_target, gm_target = 0.0, None

                if scenario == "无收入":
                    add_row(date=rand_date(ym, 10 if partial else None), channel=channel,
                            region=region, city=city, store=store, store_type=store_type,
                            category=category, subcategory=subs[0], sku="", supplier=sup,
                            order_id=new_order(ym), qty=0, rev=0.0,
                            cogs=rnd.uniform(3_000, 8_000))
                    continue

                if rev_target <= 0:
                    continue

                n_rows = 2 if category != "家电" else 3
                if scenario == "其他变化" and ym in ("2026-09", "2026-10"):
                    w = fixed_w[:n_rows] if n_rows == 2 else [0.4, 0.35, 0.25]
                    noise = [1.0] * n_rows
                else:
                    raw = [rnd.uniform(0.3, 0.7) for _ in range(n_rows)]
                    w = [x / sum(raw) for x in raw]
                    noise = [rnd.uniform(0.97, 1.03) for _ in range(n_rows)]
                total_cogs = rev_target * (1.0 - gm_target) if gm_target is not None else 0.0
                cparts = [total_cogs * x * nz for x, nz in zip(w, noise)]
                sc = total_cogs / sum(cparts) if sum(cparts) else 0.0
                cparts = [x * sc for x in cparts]

                for j in range(n_rows):
                    rev_row = rev_target * w[j]
                    cogs_row = cparts[j]
                    sub = subs[j % len(subs)]
                    sku, price = RETAIL_PRODUCTS[sub][(unit_idx + j) % len(RETAIL_PRODUCTS[sub])]
                    qty = max(1, int(round(rev_row / price)))
                    rev_row = qty * price
                    kw = dict(date=rand_date(ym, 5 if partial else None), channel=channel,
                              region=region, city=city, store=store, store_type=store_type,
                              category=category, subcategory=sub, sku=sku,
                              order_id=new_order(ym), qty=qty, rev=rev_row, cogs=cogs_row)
                    if category == "家电":
                        kw.update(supplier=RETAIL_SUPPLIERS[category][j % 2])
                    else:
                        kw.update(supplier=sup)
                    add_row(**kw)

    # ── 埋入边界数据 ────────────────────────────────────────────
    # 1) 退货行（负收入，保留）
    add_row(date="2026-10-20", channel="线下", region="华东", city="上海",
            store="上海旗舰店", store_type="旗舰店", category="服饰",
            subcategory="男装", sku="衬衫", supplier="云裳服饰",
            order_id=new_order("2026-10"), qty=-3, rev=-477.00, cogs=-260.00,
            is_return="1")
    # 2) 无成本行（GM=100%）：深圳标准店 / 家电 / 2026-10
    for r in rows:
        if (r[1].startswith("2026-10") and r[5] == "深圳标准店" and r[7] == "家电"):
            r[13] = "0.00"
    # 3) 过滤行：record_status='作废'
    for ym in ("2026-09", "2026-10"):
        add_row(date=rand_date(ym), channel="线上", region="华东", city="上海",
                store="上海旗舰店", store_type="旗舰店", category="食品",
                subcategory="生鲜", sku="鲜奶", supplier="鲜达供应链",
                order_id=new_order(ym), qty=999, rev=9_999_999.00, cogs=6_000_000.00,
                status="作废")
    # 4) 脏日期
    for bad in ("2001-01-15", "2525-12-31"):
        add_row(date=bad, channel="线下", region="华东", city="上海",
                store="上海旗舰店", store_type="旗舰店", category="食品",
                subcategory="生鲜", sku="鲜奶", supplier="鲜达供应链",
                order_id=new_order("2026-10"), qty=999, rev=8_888_888.00, cogs=1_000.00)
    # 5) 维度缺失值
    add_row(date="2026-10-08", channel="线下", region="华北", city="北京",
            store="北京社区店", store_type="社区店", category="日用",
            subcategory="", sku="抽纸", supplier="", order_id=new_order("2026-10"),
            qty=120, rev=2_640.00, cogs=1_800.00)
    add_row(date="2026-09-08", channel="线下", region="华北", city="北京",
            store="北京社区店", store_type="社区店", category="日用",
            subcategory="", sku="抽纸", supplier="", order_id=new_order("2026-09"),
            qty=110, rev=2_420.00, cogs=1_700.00)

    out = os.path.join(ROOT, "retail", "store_sales.csv")
    n = write_csv(out, RETAIL_HEADER, rows)
    print(f"[retail] store_sales.csv {n} rows")
    return n


# ══════════════════════════════════════════════════════════════════
# 契约 / profile / manifest / README
# ══════════════════════════════════════════════════════════════════
ACME_CONTRACTS = """tenant: acme
contracts:
  - key: metric.net_revenue
    name: 净收入
    version: 1
    source: gt.settle_detail
    definition: SUM(revenue_usd)
    filters:
      - revenue_row_status = '正常'
      - revenue_row_type = 'normal'
  - key: metric.net_cost
    name: 净成本
    version: 1
    source: gt.settle_detail
    definition: SUM(cost_usd)
    filters:
      - cost_row_status = '正常'
      - cost_row_type = 'normal'
  - key: metric.service_qty
    name: 服务人次
    version: 1
    source: gt.settle_detail
    definition: SUM(service_units)
    filters:
      - revenue_row_status = '正常'
      - revenue_row_type = 'normal'
"""

RETAIL_CONTRACTS = """tenant: retail
contracts:
  - key: metric.net_revenue
    name: 净销售额
    version: 1
    source: gt.store_sales
    definition: SUM(net_revenue_cny)
    filters:
      - record_status = '正常'
    note: 退货行 is_return=1（负收入）保留，不得按 rev>0 过滤
  - key: metric.net_cost
    name: 销售成本
    version: 1
    source: gt.store_sales
    definition: SUM(cogs_cny)
    filters:
      - record_status = '正常'
  - key: metric.units_sold
    name: 销售件数
    version: 1
    source: gt.store_sales
    definition: SUM(units_sold)
    filters:
      - record_status = '正常'
"""

ACME_PROFILE = """theme: movement-analysis
schema_version: 1
version: 1
tenant: acme
owner: finance-bp

source:
  truth: gt.settle_detail
  period_field: settle_date
  period_grain: month
  time_bounds: { required: true }
  cube:
    grain: per_segment_path
    freshness: { sla: 26h, on_stale: refresh }

metrics:
  revenue: { contract: metric.net_revenue }
  cost:    { contract: metric.net_cost }
  qty:     { contract: metric.service_qty, optional: true }

comparison:
  anchor:
    policy: last_complete_month
    rev_ratio_min: 0.80
    scan_months: 6
    base: previous_complete_month
    override: { allow: true, requires_reason: true }
  windows:
    - { id: mom, type: current_vs_prev }
    - { id: ytd, type: ytd_vs_prior_year }

dimensions:
  - { id: region,        field: region_code,          label: 区域,     null_label: 未标注 }
  - { id: business_line, field: business_line,           label: 业务线,   null_label: 未标注 }
  - { id: client,        field: client_name,           label: 客户,     null_label: 未标注 }
  - { id: product,       field: product_name, label: 产品,     null_label: 未标注 }
  - { id: site_type,     field: site_type,      label: 站点类型, null_label: 未标注 }
  - { id: site,          field: site_name,             label: 站点,     null_label: 未标注 }
  - { id: network,       field: network_code,      label: 网点,     null_label: 未标注 }
  - { id: city_type,     field: city_tier,               label: 城市类型, null_label: 未标注 }
  - { id: citypair,      concat: [origin_city, "→", destination_city], label: 城市对, null_label: 未标注 }
  - { id: carlevel,      field: vehicle_class,         label: 车型,     null_label: 未标注 }
  - { id: l1,            field: category_l1, label: L1,   null_label: 未分层 }
  - { id: l3,            field: category_l3, label: L3,   null_label: 未分层 }
  - { id: agreement,     field: contract_code, label: 协议,     null_label: 无协议 }

subject:
  levels:
    - [region]
    - [business_line]
    - [client]
    - [product]
  leaf: [client, product]

segments:
  key: product
  unmapped: fail
  mapping:
    A:  [云端候机厅, 单次候机厅, 快速通道, 嘉宾接待, 尊享接待, 优先通行, 列车餐食]
    B:  [专车接送, 城市快车, 包车出行, 跨城接送, 车联增值]
    C:  [电子券, 支付立减, 通用礼券, 精选好物, 健康权益, 健康体检, 酒店住宿, 演出票务]
    D1: [会籍服务费, 品牌联名, 年度会员, 出行权益卡]
    D2: [系统运维服务, 主题活动, 营销场景]
    D3: [出行管家, 权益礼包, 其他服务]
  paths:
    A:  { template: volume_price, steps: [site_type, site, network] }
    B:  { template: volume_price, steps: [city_type, citypair, carlevel, network] }
    C:  { template: volume_price, steps: [l1, l3, network] }
    D1: { template: subscription, steps: [agreement] }
    D2: { template: project,      steps: [agreement] }
    D3: { template: volume_price, steps: [network] }

thresholds:
  bands:
    - { id: A, min: 100, rev_pct: 0.15, rev_abs: 5,   gm_pp: 2,    gp_abs: 2 }
    - { id: B, min: 20,  rev_pct: 0.20, rev_abs: 3,   gm_pp: 3,    gp_abs: 1 }
    - { id: C, min: 5,   rev_pct: 0.30, rev_abs: 1,   gm_pp: 5,    gp_abs: 0.5 }
    - { id: D, min: 0,   rev_pct: 0.50, rev_abs: 0.5, gm_pp: null }
  volume_floor: 1
  label_mode: sign
  topn: { site: 10, citypair: 10, l3: 10, network: 8 }

guards:
  no_cost_max_gm: 0.9999
  gm_min: -1.0
  closure_tolerance_pp: 0.01
  closure_tolerance_amount: 0.0001
  negative_revenue: keep
  qty_zero: degrade
  round_policy: check_before_round

locale:
  currency: USD
  scale: 10000
  display_unit: 万$
  tax: excluded

outputs:
  - dashboard.movement
  - report.movement_summary
"""

RETAIL_PROFILE = """theme: movement-analysis
schema_version: 1
version: 1
tenant: retail
owner: retail-fp&a

source:
  truth: gt.store_sales
  period_field: sale_date
  period_grain: month
  time_bounds: { required: true }
  cube:
    grain: per_segment_path
    freshness: { sla: 26h, on_stale: refresh }

metrics:
  revenue: { contract: metric.net_revenue }
  cost:    { contract: metric.net_cost }
  qty:     { contract: metric.units_sold }

comparison:
  anchor:
    policy: last_complete_month
    rev_ratio_min: 0.80
    scan_months: 6
    base: previous_complete_month
    override: { allow: true, requires_reason: true }
  windows:
    - { id: mom, type: current_vs_prev }
    - { id: ytd, type: ytd_vs_prior_year }

dimensions:
  - { id: region,      field: region,      label: 大区,     null_label: 未标注 }
  - { id: channel,     field: channel,     label: 渠道,     null_label: 未标注 }
  - { id: store,       field: store_name,  label: 门店,     null_label: 未标注 }
  - { id: category,    field: category,    label: 品类,     null_label: 未标注 }
  - { id: subcategory, field: subcategory, label: 二级品类, null_label: 未分类 }
  - { id: store_type,  field: store_type,  label: 店型,     null_label: 未标注 }
  - { id: supplier,    field: supplier_name, label: 供应商, null_label: 未标注 }

subject:
  levels:
    - [region]
    - [store]
    - [category]
  leaf: [store, category]

segments:
  key: category
  unmapped: fail
  mapping:
    食品: [食品]
    日用: [日用]
    家电: [家电]
    服饰: [服饰]
  paths:
    食品: { template: volume_price, steps: [subcategory, store_type, store] }
    日用: { template: volume_price, steps: [subcategory, store_type, store] }
    家电: { template: volume_price, steps: [subcategory, supplier, store] }
    服饰: { template: volume_price, steps: [subcategory, store] }

thresholds:
  bands:
    - { id: A, min: 1000000, rev_pct: 0.15, rev_abs: 50000, gm_pp: 2,    gp_abs: 20000 }
    - { id: B, min: 200000,  rev_pct: 0.20, rev_abs: 30000, gm_pp: 3,    gp_abs: 10000 }
    - { id: C, min: 50000,   rev_pct: 0.30, rev_abs: 10000, gm_pp: 5,    gp_abs: 5000 }
    - { id: D, min: 0,       rev_pct: 0.50, rev_abs: 5000,  gm_pp: null }
  volume_floor: 10000
  label_mode: sign
  topn: { subcategory: 10, supplier: 10, store: 10 }

guards:
  no_cost_max_gm: 0.9999
  gm_min: -1.0
  closure_tolerance_pp: 0.01
  closure_tolerance_amount: 0.01
  negative_revenue: keep
  qty_zero: degrade
  round_policy: check_before_round

locale:
  currency: CNY
  scale: 1
  display_unit: 元
  tax: excluded

outputs:
  - dashboard.movement
  - report.movement_summary
"""


def write_manifest(acme_rows, retail_rows):
    text = f"""# Mock 数据源清单（由 generate.py 生成）
tenants:
  - id: acme
    name: Acme 差旅权益结算（结算明细，虚构字段名）
    profile: profiles/acme.yml
    contracts: acme/metric-contracts.yml
    sources:
      - truth: gt.settle_detail
        file: acme/settle_detail.csv
        format: csv
        rows: {acme_rows}
        period_field: settle_date
        currency: USD
    expected:
      anchor: 2026-10
      base: 2026-09
      windows: [mom, ytd]
      incomplete_month: 2026-11        # 收入 < 80%，锚点应回落到 2026-10
      edge_cases: [负收入冲正, 无成本行, 零收入有成本, 基期为零, 本期为零, 其他变化, 维度缺失, 过滤行, 脏日期]

  - id: retail
    name: Retail 连锁门店销售（完全不同维度体系）
    profile: profiles/retail.yml
    contracts: retail/metric-contracts.yml
    sources:
      - truth: gt.store_sales
        file: retail/store_sales.csv
        format: csv
        rows: {retail_rows}
        period_field: sale_date
        currency: CNY
    expected:
      anchor: 2026-10
      base: 2026-09
      windows: [mom, ytd]
      incomplete_month: 2026-11
      edge_cases: [退货负收入, 无成本行, 零收入有成本, 基期为零, 本期为零, 其他变化, 维度缺失, 作废行, 脏日期]
"""
    write_text(os.path.join(ROOT, "sources.yml"), text)


README = """# mock-data · 财务移动分析演示数据源

> 仅用于验证 [docs/09-movement-analysis.md](../docs/09-movement-analysis.md) 的通用内核与 profile 配置。
> 全部为合成数据（确定性 seed=20261228），不含任何真实客户/金额。
> 重新生成：`python3 mock-data/generate.py`

## 目录

```
mock-data/
├── generate.py                 # 确定性生成脚本
├── sources.yml                 # 数据源清单（租户 → 文件 / profile / 契约）
├── profiles/
│   ├── acme.yml                # 租户 A profile（结算型，A/B/C/D1/D2/D3 分段）
│   └── retail.yml              # 租户 B profile（门店零售型，不同维度体系）
├── acme/
│   ├── settle_detail.csv       # 结算明细（虚构字段名，USD 不含税）
│   └── metric-contracts.yml
└── retail/
    ├── store_sales.csv         # 门店销售明细（CNY）
    └── metric-contracts.yml
```

## 两个租户证明「方法固定、维度可配」

| | acme（结算型） | retail（门店零售型） |
|---|---|---|
| 分析对象层级 `subject.levels` | 区域 → 业务线 → 客户 → 产品 | 大区 → 门店 → 品类 |
| 叶子 `subject.leaf` | `[client, product]` | `[store, category]` |
| 分段 `segments.key` | 产品（A/B/C/D1/D2/D3） | 品类（食品/日用/家电/服饰） |
| 路径模板 | `volume_price` + `subscription` + `project` | 全部 `volume_price`，不同 steps |
| 下钻维度 | 站点类型/站点/网点、城市对/车型、L1/L3、协议 | 二级品类/店型/供应商/门店 |
| 币种与单位 | USD，`scale: 10000`，万$ | CNY，`scale: 1`，元 |
| 阈值分档 | 万$ 量级（A≥100 等） | 元量级（A≥1,000,000 等） |

## 关键列

### acme / settle_detail.csv

| 列 | 说明 |
|---|---|
| `settle_date` | 期间字段（日期） |
| `region_code` / `business_line` | 区域 / 业务线（区域间业务线不重叠） |
| `client_name` / `product_name` | 客户 / 产品 |
| `site_type` / `site_name` / `network_code` | 站点类型 / 站点 / 网点（A 组路径） |
| `city_tier` / `origin_city` / `destination_city` / `vehicle_class` | 城市类型 / 城市对 / 车型（B 组路径） |
| `category_l1` / `category_l3` | L1 / L3（C 组路径） |
| `contract_code` | 协议（D1/D2 路径） |
| `service_units` | 数量（D1/D2 为 0，验证缺数量降级） |
| `revenue_usd` | 收入（USD，列名含 tax 实为不含税） |
| `cost_usd` | 成本（USD） |
| `revenue_row_status` / `revenue_row_type` | 收入侧过滤条件（`正常` / `normal`） |
| `cost_row_status` / `cost_row_type` | 成本侧过滤条件（`正常` / `normal`） |

### retail / store_sales.csv

| 列 | 说明 |
|---|---|
| `sale_date` | 期间字段 |
| `channel` / `region` / `city` / `store_name` / `store_type` | 渠道 / 大区 / 城市 / 门店 / 店型 |
| `category` / `subcategory` / `sku_name` | 品类 / 二级品类 / SKU |
| `supplier_name` | 供应商 |
| `units_sold` | 数量（件） |
| `net_revenue_cny` / `cogs_cny` | 收入 / 成本（CNY） |
| `is_return` | 1=退货行（负收入，**保留**） |
| `record_status` | 过滤条件：只取 `正常`（`作废` 行排除） |

## 预期结果（供内核验收）

- **锚点**：`2026-10`，基期 `2026-09`；`2026-11` 仅月初少量数据（收入环比 ≈ 8% < 80%），应被判「未落完」不选为锚点。
- **YTD 同比**：`2026-01..2026-10` vs `2025-01..2025-10`。
- **7 类异动标签**：两租户均覆盖（同步改善 / 双降 / 盈利压力 / 收入收缩但毛利增加 / 收入基数异常 / 无收入 / 其他变化）。
- **守卫与降级**：
  - 负收入冲正行（acme 客户甲/单次候机厅、retail 退货行）必须参与计算，不得过滤；
  - 无成本行（acme 客户戊/尊享接待 2026-10、retail 深圳标准店/家电 2026-10）→ GM=100% → DQ 单列；
  - 零收入有成本（acme 客户癸/营销场景、retail 成都旗舰店/食品）→ 标签「无收入」+ `zero_adj`；
  - 基期为零 / 本期为零（acme 客户癸/主题活动、客户壬/品牌联名；retail 对应单元）→ 标签「收入基数异常」；
  - 「其他变化」单元 2026-09 与 2026-10 收入、毛利率完全相等；
  - 维度缺失值（空串）→ 按 `null_label` 归一（如「未标注」「未分层」「未分类」）；
  - 过滤行（acme `取消`/`refund`/`取消` 成本侧、retail `作废`）与脏日期（`2001-01-15`、`2525-12-31`）必须被契约过滤 + 时间上下界排除。
- **闭合**：因明细行是引擎聚合的原始行，量价恒等式与毛利率三层分解应在未舍入值上残差为 0（展示舍入误差 ≤ 0.01pp）。

## 使用说明

1. 先按 `docs/09-movement-analysis.md` §4.3 的校验项加载 `profiles/*.yml`；
2. 按 `metric-contracts.yml` 的过滤条件从对应 CSV 取数（期间过滤必须带上下界）；
3. 跑 `run_movement` 时以 `sources.yml` 的 `expected` 对照锚点、标签覆盖与守卫行为。
"""


def main():
    acme_rows = gen_acme()
    retail_rows = gen_retail()
    write_text(os.path.join(ROOT, "acme", "metric-contracts.yml"), ACME_CONTRACTS)
    write_text(os.path.join(ROOT, "retail", "metric-contracts.yml"), RETAIL_CONTRACTS)
    write_text(os.path.join(ROOT, "profiles", "acme.yml"), ACME_PROFILE)
    write_text(os.path.join(ROOT, "profiles", "retail.yml"), RETAIL_PROFILE)
    write_manifest(acme_rows, retail_rows)
    write_text(os.path.join(ROOT, "README.md"), README)
    print("done.")


if __name__ == "__main__":
    main()
