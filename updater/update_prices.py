#!/usr/bin/env python3
"""
TABLET BENCH — GitHub Actions 価格自動更新スクリプト

完全無料で運用できる多段価格更新エンジン:
1. 楽天市場（新品）: 楽天ウェブサービス 商品検索API（無料: RAKUTEN_APP_ID）で実売価格＆商品URLを取得
2. 中古専門店（イオシス等）: 公開検索ページから正常範囲の中古最安価格＆リンクを取得（失敗時は前回値維持）
3. Amazon / メルカリ / 公式ストア: 取得可能な構造化価格チェック＋ボット制限時は前回値＆直リンクを安全維持

※ アクセサリ類（ケース・フィルム・ペン等）やジャンク品の誤取得を防ぐため、
   除外キーワード＋機種ごとの価格下限/上限バリデーションを適用します。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import quote_plus

import requests
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent.parent
TABLETS_PATH = ROOT / "data" / "tablets.json"
PRICES_PATH = ROOT / "data" / "prices.json"

JST = timezone(timedelta(hours=9))

# 本体以外のアクセサリ・ジャンク品を弾く除外ワード
EXCLUDE_KEYWORDS = [
    "ケース", "カバー", "フィルム", "ガラス", "保護", "ペン", "pencil", "stylus",
    "キーボード", "keyboard", "充電器", "ケーブル", "アダプタ", "スタンド", "スリーブ",
    "ポーチ", "バッグ", "ジャンク", "junk", "訳あり", "画面割れ", "割れ", "液晶漏れ",
    "起動不可", "部品取り", "空箱", "箱のみ", "外箱", "レンタル", "お試し", "モック",
    "手帳型", "バンド", "ストラップ", "スキンシール", "互換", "替芯", "替え芯",
]

USED_HINT_KEYWORDS = ["中古", "再生品", "整備済み", "展示品", "開封済", "訳あり"]

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/130.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
}


def is_valid_tablet_listing(title: str, price: int, min_price: int, max_price: int, allow_used: bool = False) -> bool:
    if not isinstance(price, int) or price < min_price or price > max_price:
        return False
    lowered = title.lower()
    for word in EXCLUDE_KEYWORDS:
        if word in lowered:
            return False
    if not allow_used:
        for word in USED_HINT_KEYWORDS:
            if word in lowered:
                return False
    return True


def fetch_rakuten_api(
    session: requests.Session,
    app_id: str,
    query: str,
    min_price: int,
    max_price: int,
    used: bool = False,
) -> dict[str, Any] | None:
    """楽天商品検索API（無料）から新品または中古の最安商品＆URLを取得"""
    if not app_id:
        return None

    keyword = f"{query} 中古" if used else query
    endpoint = "https://app.rakuten.co.jp/services/api/IchibaItem/Search/20220601"
    params = {
        "applicationId": app_id,
        "keyword": keyword,
        "hits": 20,
        "sort": "+itemPrice",
        "minPrice": min_price,
        "maxPrice": max_price,
        "availability": 1,
        "formatVersion": 2,
    }

    try:
        resp = session.get(endpoint, params=params, timeout=12)
        if resp.status_code != 200:
            return None
        data = resp.json()
        items = data.get("Items") or []
        for item in items:
            title = str(item.get("itemName", ""))
            price = int(item.get("itemPrice", 0))
            url = str(item.get("itemUrl", ""))
            if not url:
                continue
            if used:
                if "中古" not in title and "美品" not in title and "白ロム" not in title:
                    continue
                if is_valid_tablet_listing(title, price, min_price, max_price, allow_used=True):
                    return {"price": price, "url": url, "status": "api"}
            else:
                if is_valid_tablet_listing(title, price, min_price, max_price, allow_used=False):
                    return {"price": price, "url": url, "status": "api"}
    except Exception:
        return None
    return None


def fetch_iosys_used(
    session: requests.Session,
    query: str,
    min_price: int,
    max_price: int,
) -> dict[str, Any] | None:
    """中古専門店イオシスの検索結果から中古タブレット本体最安を取得"""
    search_url = f"https://iosys.co.jp/items?q={quote_plus(query)}&sort=l"
    try:
        resp = session.get(search_url, headers=HEADERS, timeout=12)
        if resp.status_code != 200:
            return None
        soup = BeautifulSoup(resp.text, "html.parser")
        candidates: list[tuple[int, str]] = []

        for card in soup.select("li.item, div.item, a[href*='/items/tablet/'], a[href*='/items/']"):
            text = card.get_text(" ", strip=True)
            if not text or len(text) < 8:
                continue
            price_matches = re.findall(r"([1-9]\d{0,2}(?:,\d{3})+)\s*円", text)
            if not price_matches:
                continue
            price = int(price_matches[0].replace(",", ""))
            if not is_valid_tablet_listing(text, price, int(min_price * 0.65), max_price, allow_used=True):
                continue

            href = card.get("href") if card.name == "a" else None
            if not href:
                link = card.find("a", href=True)
                href = link["href"] if link else None
            full_url = search_url
            if href:
                full_url = href if href.startswith("http") else f"https://iosys.co.jp{href}"
            candidates.append((price, full_url))

        if candidates:
            candidates.sort(key=lambda x: x[0])
            best_price, best_url = candidates[0]
            return {"price": best_price, "url": best_url, "status": "live"}
    except Exception:
        return None
    return None


def fetch_jsonld_price(
    session: requests.Session,
    url: str,
    min_price: int,
    max_price: int,
) -> int | None:
    """公式商品ページに schema.org JSON-LD の価格があれば取得"""
    try:
        resp = session.get(url, headers=HEADERS, timeout=12)
        if resp.status_code != 200:
            return None
        soup = BeautifulSoup(resp.text, "html.parser")
        for script in soup.find_all("script", type="application/ld+json"):
            raw = script.string or ""
            if not raw.strip():
                continue
            try:
                payload = json.loads(raw)
            except json.JSONDecodeError:
                continue
            prices = extract_prices_from_jsonld(payload)
            valid = [p for p in prices if min_price <= p <= max_price]
            if valid:
                return min(valid)
    except Exception:
        return None
    return None


def extract_prices_from_jsonld(node: Any) -> list[int]:
    found: list[int] = []
    if isinstance(node, list):
        for item in node:
            found.extend(extract_prices_from_jsonld(item))
    elif isinstance(node, dict):
        if "price" in node:
            try:
                val = int(float(str(node["price"]).replace(",", "").strip()))
                found.append(val)
            except ValueError:
                pass
        if "lowPrice" in node:
            try:
                val = int(float(str(node["lowPrice"]).replace(",", "").strip()))
                found.append(val)
            except ValueError:
                pass
        for v in node.values():
            if isinstance(v, (dict, list)):
                found.extend(extract_prices_from_jsonld(v))
    return found


def merge_offer(existing: dict[str, Any] | None, fresh: dict[str, Any] | None) -> dict[str, Any]:
    """新しく取得できた価格があれば前回比(diff)を算出して反映し、未取得なら前回値を安全に保持"""
    base = dict(existing or {})
    if not fresh or not fresh.get("price"):
        base.setdefault("diff", 0)
        return base

    old_price = base.get("price")
    new_price = int(fresh["price"])
    diff = (new_price - int(old_price)) if isinstance(old_price, (int, float)) and old_price > 0 else 0

    return {
        "price": new_price,
        "url": fresh.get("url") or base.get("url", ""),
        "status": fresh.get("status", "live"),
        "diff": diff,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Update tablet prices for TABLET BENCH")
    parser.add_argument("--dry-run", action="store_true", help="Write nothing; print summary only")
    parser.add_argument("--limit", type=int, default=0, help="Limit number of tablets (for testing)")
    args = parser.parse_args()

    tablets_data = json.loads(TABLETS_PATH.read_text(encoding="utf-8"))
    prices_data = json.loads(PRICES_PATH.read_text(encoding="utf-8"))

    tablets = tablets_data.get("tablets", [])
    if args.limit > 0:
        tablets = tablets[: args.limit]

    rakuten_app_id = os.environ.get("RAKUTEN_APP_ID", "").strip()
    session = requests.Session()
    items = prices_data.setdefault("items", {})

    live_hits = 0
    total_checked = 0

    print(f"[INFO] Starting price update for {len(tablets)} tablets (RAKUTEN_APP_ID={'SET' if rakuten_app_id else 'UNSET'})")

    for tablet in tablets:
        tid = tablet["id"]
        query = tablet["searchQuery"]
        min_p = int(tablet.get("minValidPrice", 10000))
        max_p = int(tablet.get("maxValidPrice", 400000))
        entry = items.setdefault(tid, {})
        total_checked += 1

        # 1. 公式ストア JSON-LD チェック（現行モデルのみ）
        official_url = tablet.get("officialUrl", "")
        if official_url and not tablet.get("discontinued", False):
            official_price = fetch_jsonld_price(session, official_url, min_p, max_p)
            if official_price:
                entry["official"] = merge_offer(
                    entry.get("official"),
                    {"price": official_price, "url": official_url, "status": "official"},
                )
                live_hits += 1

        # 2. 楽天市場（新品・中古）- 無料楽天API
        if rakuten_app_id:
            if not tablet.get("discontinued", False):
                rakuten_new = fetch_rakuten_api(session, rakuten_app_id, query, min_p, max_p, used=False)
                if rakuten_new:
                    entry["rakuten"] = merge_offer(entry.get("rakuten"), rakuten_new)
                    live_hits += 1
                time.sleep(0.25)

            rakuten_used = fetch_rakuten_api(session, rakuten_app_id, query, int(min_p * 0.55), max_p, used=True)
            if rakuten_used and not entry.get("usedShop", {}).get("status") == "live":
                entry["usedShop"] = merge_offer(entry.get("usedShop"), rakuten_used)
            time.sleep(0.25)

        # 3. 中古専門店（イオシス）
        iosys_used = fetch_iosys_used(session, query, min_p, max_p)
        if iosys_used:
            entry["usedShop"] = merge_offer(entry.get("usedShop"), iosys_used)
            live_hits += 1

        time.sleep(0.15)

    now_jst = datetime.now(JST).isoformat(timespec="seconds")
    prices_data["updatedAt"] = now_jst
    prices_data["updateMode"] = "github-actions-api" if rakuten_app_id else "github-actions-public"

    print(f"[DONE] Checked {total_checked} tablets, updated {live_hits} live price points at {now_jst}")

    if args.dry_run:
        print("[DRY-RUN] Skipped writing data/prices.json")
        return

    PRICES_PATH.write_text(
        json.dumps(prices_data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"[SAVED] Updated {PRICES_PATH}")


if __name__ == "__main__":
    main()
