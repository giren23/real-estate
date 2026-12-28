"""Regression checks for published comparisons and browser-side selection."""
import json
import shutil
import subprocess
from datetime import date, timedelta
from pathlib import Path

import pytest

from scripts import company_brief as company

ROOT = Path(__file__).resolve().parents[1]


def test_close_alignment_and_indicators():
    dates = [date(2026, 6, 1) + timedelta(days=i) for i in range(90)]
    dates = [d for d in dates if d.weekday() < 5]
    bars = {day: (None, 100+i, False) for i, day in enumerate(dates)}
    index = {day: (None, 200, False) for day in dates}
    item = company.comparison("MU", bars, index)
    assert set(item["returns"]) == {1, 5, 20, 60}
    last = item["close"]
    for period, data in item["returns"].items():
        assert data["spread"] == data["change"] == round((last/(last-period)-1)*100, 2)
    assert item["ema"][9] == last-4
    assert item["rsi"] == 100
    assert company.rsi14([50]*30) is None
    assert company.rsi14([20, 19]*7+[20]) == 50
    assert company.ema([4]*19, 20) is None
    bars[dates[-5]] = (None, 150, True)
    assert list(company.comparison("MU", bars, index)["returns"]) == [1]
    del bars[dates[-2]]
    assert not company.comparison("MU", bars, index)["returns"]
    del index[dates[-1]]
    assert "session" not in company.comparison("MU", bars, index)


def test_independent_of_article_selection(tmp_path):
    now = company.datetime(2026, 12, 24, 17, tzinfo=company.KST)
    result = company.build(now, lambda *_: {}, tmp_path)
    assert not result["cards"]
    assert len(result["watch"]) == len(company.WATCH)
    assert all("close" not in row for row in result["watch"])
    json.dumps(result, allow_nan=False)


@pytest.mark.skipif(not shutil.which("node"), reason="Requires Node")
def test_trade_windows_and_news_selection():
    subprocess.run(["node", "-e", """
    const assert=require('node:assert/strict');
    require('./web/trade-compare.js');
    require('./web/digest.js');
    const day=age=>new Date(Date.UTC(2026,11,28-age)).toISOString().slice(0,10);
    const row=(age,price)=>({trade_date:day(age),price_eok:price,area_m2:84.9});
    const data=[row(0,12),row(1,10),row(89,15),row(90,10),row(91,9),row(179,11),
      row(180,500),row(-1,200),row(0,0),{...row(2,19),cancelled:true},{...row(2,1),area_m2:84}];
    const a=TradeCompare.compare(data,84.9,day(0));
    assert.equal(a.now.n,3);assert.equal(a.prev.n,3);assert.equal(a.now.median,12);
    assert.equal(a.prev.median,10);assert.equal(Math.round(a.change),20);
    assert.equal(TradeCompare.compare(data.slice(1),84.9,day(0)).change,null);
    const report={requested_months:['202612'],generated_at:day(0),region_months:[
      {lawd_cd:'11111',deal_ym:'202612',status:'failed'},
      {lawd_cd:'22222',deal_ym:'202612',status:'ok'}]};
    assert.match(TradeCompare.coverage(report,'11111',day(0)),/2026.12/);
    assert.equal(TradeCompare.coverage(report,'22222',day(0)),'');
    assert.ok(TradeCompare.coverage(report,'33333',day(0)));
    const base={id:'1',title:'한국은행, 기준금리 2.5% 동결 발표',summary:'연내 추가 인하 가능성이 있다는 전망도 나왔다.',importance_score:33};
    const second={...base,id:'2',title:'한국은행 기준금리 2.5% 동결 발표',importance_score:45};
    const other={...base,id:'3',title:'한국은행 기준금리 2.0% 인하 발표'};
    const ranked=NewsDigest.rank([base,second,other]);
    assert.equal(ranked.length,2);assert.equal(ranked[0].id,'2');
    assert.equal(ranked[0].related[0].id,'1');
    assert.equal(NewsDigest.rank([base,second],'score',false).length,2);
    assert.equal(NewsDigest.digest(base).label,'전망·검토');
    assert.equal(NewsDigest.digest({...base,summary:base.title}),null);
    """], check=True, cwd=ROOT)
