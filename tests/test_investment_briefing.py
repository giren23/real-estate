from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def test_investment_briefing_page_has_top_and_bottom_pagination() -> None:
    html = (ROOT / "web" / "briefing.html").read_text(encoding="utf-8")
    script = (ROOT / "web" / "briefing.js").read_text(encoding="utf-8")
    market = (ROOT / "web" / "market.html").read_text(encoding="utf-8")
    index = (ROOT / "web" / "index.html").read_text(encoding="utf-8")

    assert 'id="briefingPaginationTop"' in html
    assert 'id="briefingPaginationBottom"' in html
    assert "SitePager.mount" in script and "?page=${n}" in script
    assert 'href="briefing.html"' in index
    assert "오늘의 투자 브리핑" in index
    assert 'href="briefing.html"' in market
    assert 'href="index.html"' in market
    assert 'href="market.html"' in market
    assert index.index('href="market.html"') < index.index('href="briefing.html"')
    assert "briefing-outline" in script and 'id="briefingDay"' in html
    assert '["verdict", "us", "kr", "sectors", "kr-top5", "us-top5", "hynix"' in script


def test_daily_generator_archives_by_date_and_reorders_pages(tmp_path, monkeypatch) -> None:
    from scripts import update_investment_briefing as generator
    output_dir = tmp_path / "briefing"
    monkeypatch.setattr(generator, "OUTPUT_DIR", output_dir)
    monkeypatch.setattr(generator, "INDEX_PATH", output_dir / "index.json")
    monkeypatch.setattr(sys, "argv", ["update_investment_briefing.py", "--date", "2026-09-11"])
    generator.main()
    payload = json.loads((output_dir / "2026-09-11.json").read_text(encoding="utf-8"))
    index = json.loads((output_dir / "index.json").read_text(encoding="utf-8"))

    assert payload["date"] == "2026-09-11"
    assert payload["schema_version"] == 4
    assert payload["title"] == "2026년 9월 11일 금요일 아침 투자 브리핑"
    assert [section["id"] for section in payload["sections"]] == ["verdict", "us", "kr", "sectors", "kr-top5", "us-top5", "hynix", "risk", "action"]
    assert all(section["summary"] for section in payload["sections"])
    assert index["pages"] == sorted(index["pages"], key=lambda page: page["date"], reverse=True)
    assert {page["date"]: page["file"] for page in index["pages"]}["2026-09-11"] == "2026-09-11.json"


def test_morning_workflow_generates_and_commits_the_archive_once() -> None:
    workflow = (ROOT / ".github" / "workflows" / "economic-indicators-daily.yml").read_text(encoding="utf-8")

    assert "python scripts/update_investment_briefing.py" in workflow
    assert "github.event_name == 'schedule'" in workflow
    assert "web/content/investment-briefing" in workflow


def test_generator_filters_accident_news_from_investment_briefing() -> None:
    from scripts.update_investment_briefing import select_investment_news

    rows = [
        {"title": "아파트 화재로 주민 대피", "tags": ["부동산"]},
        {"title": "연준 금리 결정과 미국 국채 시장", "tags": ["금리·채권"]},
        {"title": "비트코인 ETF 자금 유출", "tags": ["가상자산"]},
    ]
    selected = select_investment_news(rows)

    assert [row["title"] for row in selected] == [
        "연준 금리 결정과 미국 국채 시장",
        "비트코인 ETF 자금 유출",
    ]


def test_briefing_distinguishes_confirmed_facts_from_monitoring_items() -> None:
    from scripts.update_investment_briefing import FACT_LANGUAGE_RULE, build_payload

    payload = build_payload("2026-09-11")
    sectors = next(section for section in payload["sections"] if section["id"] == "sectors")
    hynix = next(section for section in payload["sections"] if section["id"] == "hynix")

    assert FACT_LANGUAGE_RULE in sectors["details"]
    assert "고객사·제품·수량 또는 계약금액·기간" in hynix["checks"][0]
    assert all(item["reason"].startswith("관찰:") for item in hynix["rankings"][0]["items"])
