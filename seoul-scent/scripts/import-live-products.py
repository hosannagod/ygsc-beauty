#!/usr/bin/env python3
"""Import the three supplied Live Desk product workbooks after reviewing --dry-run."""
import argparse
import collections
import json
import os
import re
import urllib.error
import urllib.request
import http.cookiejar
from pathlib import Path

import openpyxl


def amount(value):
    if value is None or str(value).strip() == "":
        return None
    if isinstance(value, (int, float)) and int(value) == value and value >= 0:
        return int(value)
    digits = re.sub(r"[₩,\s]", "", str(value))
    return int(digits) if re.fullmatch(r"\d+", digits) else None


def string(value):
    return str(value).strip() if value is not None else ""


def brand_rows(path):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    for sheet in workbook:
        header = [string(x) for x in next(sheet.iter_rows(min_row=4, max_row=4, max_col=13, values_only=True))]
        col = {name: i for i, name in enumerate(header) if name}
        for number, row in enumerate(sheet.iter_rows(min_row=5, max_col=13, values_only=True), 5):
            get = lambda key: row[col[key]] if key in col else None
            name = string(get("Product Name(KR)"))
            if not name:
                continue
            yield {
                "source_key": f"brand-supply:{sheet.title}:{number}",
                "source_label": f"브랜드 공급리스트 · {sheet.title} · {number}행",
                "brand": sheet.title,
                "name": name,
                "name_en": string(get("Product Name(EN)")),
                "barcode": string(get("Barcode")),
                "volume": string(get("Volume")),
                "retail_price": amount(get("Retail Price")),
                "supply_price": amount(get("Wholsale Price")),
                "status": "review",
            }


def proposal_rows(path):
    sheet = openpyxl.load_workbook(path, read_only=True, data_only=True).active
    for number, row in enumerate(sheet.iter_rows(min_row=2, max_col=8, values_only=True), 2):
        if not string(row[2]):
            continue
        yield {
            "source_key": f"proposal-2026-11-27:{number}",
            "source_label": f"상품제안리스트 2026-11-27 · {number}행",
            "brand": string(row[0]),
            "category": string(row[1]),
            "name": string(row[2]),
            "retail_price": amount(row[3]),
            "lowest_price": amount(row[4]),
            "supply_price": amount(row[5]),
            "stock_qty": amount(row[6]),
            "product_url": string(row[7]),
            "status": "review",
        }


def groupbuy_rows(path):
    sheet = openpyxl.load_workbook(path, read_only=True, data_only=True).active
    for number, row in enumerate(sheet.iter_rows(min_row=2, max_col=4, values_only=True), 2):
        if not string(row[1]):
            continue
        yield {
            "source_key": f"groupbuy:{number}",
            "source_label": f"공구 상품리스트 · {number}행",
            "name": string(row[1]),
            "supply_price": amount(row[2]),
            "retail_price": amount(row[3]),
            "status": "review",
        }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--brand-file", type=Path, required=True)
    parser.add_argument("--proposal-file", type=Path, required=True)
    parser.add_argument("--groupbuy-file", type=Path, required=True)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    rows = [*brand_rows(args.brand_file), *proposal_rows(args.proposal_file), *groupbuy_rows(args.groupbuy_file)]
    keys = [row["source_key"] for row in rows]
    if len(keys) != len(set(keys)):
        raise SystemExit("중복된 원본 키가 있습니다.")
    counts = dict(collections.Counter(row["source_key"].split(":")[0] for row in rows))
    missing = sum(row.get("supply_price") is None for row in rows)
    print(json.dumps({"count": len(rows), "by_source": counts, "missing_supply_price": missing}, ensure_ascii=False))
    if not args.apply:
        print("Dry run only. Review the workbook mapping, then pass --apply to register these rows.")
        return
    email = os.environ["SEOUL_SCENT_ADMIN_EMAIL"]
    password = os.environ["SEOUL_SCENT_ADMIN_PASSWORD"]
    base = os.environ.get("SEOUL_SCENT_ORIGIN", "https://seoul-scent.onrender.com").rstrip("/")
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def post(path, body):
        request = urllib.request.Request(base + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
        try:
            with opener.open(request, timeout=60) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            raise RuntimeError(f"HTTP {error.code}: {error.read().decode()[:300]}") from error

    post("/api/login", {"email": email, "password": password})
    result = post("/api/work/admin/live/products/import", {"rows": rows})
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
