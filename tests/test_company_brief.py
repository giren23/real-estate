import json
from datetime import datetime, timedelta
from copy import deepcopy

import pytest

from scripts import company_brief as cb


def clock(value):
    return datetime.fromisoformat(value).astimezone(cb.KST)


NOW = clock("2026-12-12T10:00+09:00")
ROW = {
    "published_time": "2026-12-12T08:00+09:00", "detail_visible": True, "publication_status": "detail",
    "article_body_status": "full_text", "quality_gate": {"passed": True}, "identity_check": {"ok": True},
    "title": "브로드컴 실적과 다음 분기 매출 전망", "article_source_url": "https://example.org/article",
    "article_summary": ["브로드컴이 실적을 공개하면서 다음 분기 매출 전망을 조정했다고 밝혔다. "
                        "고객사별 주문 물량은 알려지지 않았고 계약 조건은 추가 공시를 통해 검토해야 한다."],
}


def test_verified_company_selection():
    assert len(cb.select([ROW, ROW], NOW)) == 1
    assert cb.extract(ROW, NOW)["symbol"] == "AVGO"
    for key, value in [("quality_gate", {"passed": False}), ("identity_check", {}),
                       ("publication_status", "statistics_only"), ("article_summary", []),
                       ("article_source_url", "javascript:alert(1)"), ("article_body_status", "verified_excerpt"),
                       ("published_time", "2026-12-12T20:00+09:00"), ("published_time", "2026-12-12"),
                       ("title", "엔비디아 매출 전망"), ("detail_visible", False)]:
        assert cb.extract({**ROW, key: value}, NOW) is None
    assert not cb.select([ROW], NOW+timedelta(days=4))


def test_context_and_specific_catalyst_precede_generic_sector():
    factory = {**ROW, "title": "인텔 반도체 후공정 공장 신설",
               "article_summary": ["반도체 기업들이 말레이시아에 투자하고 있다. 인텔이 현지 후공정 공장 신설을 검토하고 있다고 밝혔다. 추가로 자금을 투입할지에 대해서는 아직 확정하지 않았다."]}
    result = cb.extract(factory, NOW)
    assert result["theme"] == "설비투자" and "말레이시아" in result["summary"]
    loss = {**ROW, "title": "알테오젠 임상 중단", "article_summary": [
        "알테오젠이 임상 시험을 중단했다고 발표했다. 시험을 다시 시작할지 여부와 추가 자금이 필요한지에 대해서는 회사가 구체적인 계획을 추후 공시하겠다고 설명했다."]}
    assert cb.extract(loss, NOW)["theme"] == "임상 차질"


def bars(symbol, prices):
    local = cb.KST if symbol.endswith(".KS") else cb.NY
    return {dt.date(): (dt, price, False) for n, price in enumerate(prices)
            for dt in [datetime(2026, 12, 9+n, 16, tzinfo=local)]}


def test_post_close_and_weekend_cannot_explain_prior_move():
    stock, idx = bars("AVGO", [100, 110, 99]), bars("^GSPC", [200, 210, 210])
    result = cb.observed("AVGO", stock, idx, clock("2026-12-12T06:01+09:00"), NOW)
    assert result["status"] == "pending" and result["change"] == -10
    assert "보도 전" in cb.outlook({"price": result})
    seen = cb.observed("AVGO", stock, idx, clock("2026-12-11T06:01+09:00"), NOW)
    assert seen["status"] == "observed" and seen["session"] == "2026-12-11"
    assert seen["spread"] == -10 and seen["previous"] == 110
    first = cb.observed("AVGO", stock, idx, clock("2026-12-10T23:00+09:00"), NOW)
    assert first["change"] == 10 and first["spread"] == 5 and first["session"] == "2026-12-10"
    assert first["history"][-1]["date"] == first["session"]


def test_missing_session_split_and_missing_index():
    stock, idx = bars("AVGO", [100, 107, 99]), bars("^GSPC", [200, 210, 220])
    when = clock("2026-12-10T23:00+09:00")
    assert cb.observed("AVGO", stock, {}, when, NOW)["spread"] is None
    day = sorted(stock)[1]
    stock[day] = (*stock[day][:2], True)
    assert cb.observed("AVGO", stock, idx, when, NOW)["status"] == "unavailable"
    del stock[day]
    assert cb.observed("AVGO", stock, idx, when, NOW)["status"] == "unavailable"


def test_local_clock_dst_no_unfinished_candles_or_wrong_currency():
    moment = clock("2026-07-01T09:30-04:00")
    payload = {"chart": {"result": [{"meta": {"symbol": "AVGO", "currency": "USD",
        "exchangeTimezoneName": "America/New_York"}, "timestamp": [moment.timestamp()],
        "indicators": {"quote": [{"close": [55]}], "adjclose": [{"adjclose": [45]}]}}]}}
    assert not cb.decode_quotes(payload, "AVGO", clock("2026-07-02T05:12+09:00"))
    completed = cb.decode_quotes(payload, "AVGO", clock("2026-07-02T05:16+09:00"))
    assert list(completed.values())[0][1] == 55
    wrong = deepcopy(payload)
    wrong["chart"]["result"][0]["meta"]["currency"] = "KRW"
    with pytest.raises(ValueError):
        cb.decode_quotes(wrong, "AVGO", NOW)


def test_article_and_quote_fallback(tmp_path):
    assert not cb.build(NOW, lambda *_: {}, tmp_path)["cards"]
    (tmp_path / "2026-12-12.json").write_text(json.dumps({"date": "2026-12-12", "items": [ROW]}), encoding="utf8")
    card = cb.build(NOW, lambda *_: {}, tmp_path)["cards"][0]
    assert card["price"]["status"] == "unavailable"
    assert card["source"] == ROW["article_source_url"] and "보류" in card["outlook"]
