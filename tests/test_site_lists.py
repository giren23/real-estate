import json
import shutil
import subprocess
from pathlib import Path

import pytest

from scripts.build_site_lists import build

ROOT = Path(__file__).resolve().parents[1]


def test_deploy_lists_omit_cancellations_and_retain_matching_sales(tmp_path):
    data = tmp_path / "data"
    news = tmp_path / "content" / "news"
    data.mkdir()
    news.mkdir(parents=True)
    sale = dict(apt_name="단지", region_name="서울", dong="신동", area_m2=84,
                floor=0, price_manwon=12345, trade_date="2026-03-31")
    records = [sale, sale, dict(sale, cancelled=True), dict(sale, price_manwon=None),
               dict(sale, trade_date="2026-04-01", floor=None)]
    raw = json.dumps(records)
    (data / "latest_trades.json").write_text(raw, encoding="utf8")
    (data / "meta.json").write_text("{}", encoding="utf8")
    index = {"archives": [{"date": "2026-04-01"}], "items": [1], "latest_items": [2]}
    (news / "index.json").write_text(json.dumps(index), encoding="utf8")
    build(tmp_path)
    assert (data / "latest_trades.json").read_text(encoding="utf8") == raw
    def read(p):
        return json.loads(p.read_text(encoding="utf8"))
    assert read(news / "archive-list.json") == {"archives": index["archives"]}
    assert read(data / "recent/index.json")["days"] == [
        {"date": "2026-04-01", "count": 1}, {"date": "2026-03-31", "count": 2}
    ]
    assert read(data / "recent/2026-03-31.json")["rows"] == [["단지", "서울", "신동", 84, 0, 12345]] * 2


@pytest.mark.skipif(not shutil.which("node"), reason="node required")
def test_page_window_and_trade_history():
    subprocess.run(["node", "-e", r"""
const assert=require("node:assert/strict"),fs=require("node:fs");
global.window={};
require("./web/pagination.js");
const p=global.SitePager=window.SitePager;
assert.deepEqual(p.numbers(0,1),[]);
assert.deepEqual(p.numbers(74,1),[1,2,3,null,74]);
assert.deepEqual(p.numbers(74,32),[31,32,33,null,74]);
assert.deepEqual(p.numbers(74,74),[70,71,72,73,74]);
for(const total of [1,2,3,4,5,6,7,8,10,74,80,1000]){
  for(let n=1;n<=total;n++){
    const keys=p.numbers(total,n);
    assert.ok(keys.length<=5);
    if(n<=2)assert.equal(keys[0],1);
    assert.equal(keys.at(-1),total);
    assert.ok(keys.filter(value=>value===null).length<=1);
    assert.ok(keys.includes(n));
    if(n>1)assert.ok(keys.includes(n-1));
    if(n<total)assert.ok(keys.includes(n+1));
    const nums=keys.filter(Boolean);
    assert.deepEqual(nums,[...new Set(nums)].sort((a,b)=>a-b));
  }
}
const rows=Array.from({length:127},(_,i)=>i);
assert.deepEqual(Array.from({length:9},(_,i)=>p.slice(rows,i+1,15).rows).flat(),rows);
assert.equal(p.slice(rows,100,15).current,9);
assert.equal(p.slice(rows,-10,15).current,1);
assert.equal(p.slice([],2,15).start,0);
const source=fs.readFileSync("./web/app.js","utf8");
const apartmentGroups=[{key:"a",apt_name:"test",trades:["2026-02-27","2026-02-28","2026-03-31","2026-03-31"]
  .map(trade_date=>({area_m2:84,price_eok:1,trade_date}))}];
const esc=String,areaComparisonLabel=String,fmt=String;
const board={series:[{key:"a",area:84,id:"one"},{key:"a",area:84,id:"two"}]};
const get=new Function("apartmentGroups","esc","areaComparisonLabel","fmt",
  source.slice(source.indexOf("const tradePageData="),source.indexOf("function renderBoardChart("))+
  "return b=>{graphTradeHistoryHtml(b);return tradePageData.get(b).filteredRows;}");
const filtered=get(apartmentGroups,esc,areaComparisonLabel,fmt);
assert.deepEqual(filtered(board).map(r=>r.row.trade_date),["2026-03-31","2026-03-31","2026-02-28"]);
assert.equal(filtered({...board,tradeHistoryHiddenSeries:["one"]}).length,0);
"""], cwd=ROOT, check=True)
