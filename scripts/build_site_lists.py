"""Generate small read-only views in the deployment directory from the published snapshots."""
from __future__ import annotations

import json
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")


def build(site: Path) -> None:
    public = site / "data"
    output = public / "recent"
    output.mkdir(parents=True, exist_ok=True)
    metadata = read(public / "meta.json")
    by_day = defaultdict(list)
    records = read(public / "latest_trades.json")
    for row in records:
        if row.get("cancelled"):
            continue
        day = date.fromisoformat(row["trade_date"]).isoformat()
        price = row.get("price_manwon")
        if not row.get("apt_name") or not price or price <= 0 or not row.get("area_m2") or row["area_m2"] <= 0:
            continue
        # Distinct official transactions can have identical price, floor and area.
        by_day[day].append([row["apt_name"], row["region_name"], row["dong"],
                            row["area_m2"], row.get("floor"), price])
    days = []
    for day in sorted(by_day, reverse=True):
        rows = by_day[day]
        write(output / f"{day}.json", {"date": day, "rows": rows})
        days.append({"date": day, "count": len(rows)})
    write(output / "index.json", {"days": days, "updated_at": metadata.get("updated_at"),
                                  "capped": len(records) >= 50000})
    news = site / "content" / "news"
    index = read(news / "index.json")
    write(news / "archive-list.json", {k: index[k] for k in
          ("updated_at", "total_articles", "detailed_articles", "archives", "latest_verified_archive",
           "recovery_queue", "recovery_queue_count") if k in index})


if __name__ == "__main__":
    build(Path(sys.argv[1]))
