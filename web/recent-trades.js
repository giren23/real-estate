(() => {
  "use strict";
  const $=id=>document.getElementById(id), panel=$("recentFeed");
  if(!panel)return;
  const dates=$("feedDate"), query=$("feedSearch"), sort=$("feedSort"), count=$("feedCount"), rows=$("feedRows"), nav=$("feedPager");
  const fmt=n=>n.toLocaleString("ko-KR"), collator=new Intl.Collator("ko",{numeric:true});
  const key=value=>String(value).replace(/\s/g,"").toLocaleLowerCase("ko");
  const price=n=>n>=10000?`${fmt(Math.floor(n/10000))}억${n%10000?" "+fmt(n%10000)+"만":""}원`:fmt(n)+"만원";
  const get=async path=>{
    const response=await fetch("data/"+path,{cache:"no-cache"});
    if(!response.ok)throw Error("공개 자료를 불러오지 못했습니다.");
    return response.json();
  };
  const cell=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e;};
  let index, currentRows=[], filtered=[], page=1, request=0, started=false;
  const cache=new Map();
  function render() {
    const part=SitePager.slice(filtered,page,15);
    count.textContent=`${dates.value} 계약 · ${fmt(filtered.length)}건${filtered.length?` 중 ${fmt(part.start)}–${fmt(part.end)}번째`:" · 검색 결과가 없습니다."}`;
    rows.replaceChildren();
    for(const [name,region,dong,area,floor,amount] of part.rows) {
      const row=document.createElement("div"), address=document.createElement("div"), unit=document.createElement("div");
      row.className="feed-row";unit.className="feed-unit";
      address.append(cell("b",name),cell("small",region+" "+dong));
      unit.textContent=`전용 ${area}㎡`;
      unit.append(cell("small",floor==null||floor===""?"층 미제공":floor+"층"));
      row.append(address,unit,cell("strong",price(amount)));rows.append(row);
    }
    SitePager.mount(nav,part.total,part.current,{change:n=>{page=n;render();SitePager.reveal(count);},jump:part.total>10});
  }
  function filter() {
    page=1;
    const term=key(query.value);
    filtered=currentRows.filter(r=>!term||key(r[1]+r[2]+r[0]).includes(term));
    filtered.sort((a,b)=> (sort.value==="high"?b[5]-a[5]:sort.value==="low"?a[5]-b[5]:0)
      ||collator.compare(a[1],b[1])||collator.compare(a[2],b[2])||collator.compare(a[0],b[0]));
    render();
  }
  function failure(retry) {
    count.textContent="실거래 자료를 불러오지 못했습니다.";
    const button=cell("button","다시 시도");button.type="button";button.className="feed-retry";button.onclick=retry;
    count.append(button);
  }
  async function day() {
    const token=++request, selected=dates.value;
    query.disabled=sort.disabled=true;
    rows.replaceChildren();nav.replaceChildren();nav.hidden=true;
    count.textContent="계약일별 실거래를 불러오는 중입니다.";
    try {
      const payload=cache.get(selected)||await get("recent/"+encodeURIComponent(selected)+".json");
      if(request!==token)return;
      if(payload.date!==selected||payload.rows.length!==index.days.find(d=>d.date===selected).count)throw Error("기준일 불일치");
      cache.set(selected,payload);
      currentRows=payload.rows;
      query.disabled=sort.disabled=false;
      filter();
    }catch{if(token===request)failure(init);}
  }
  async function init() {
    started=true;
    count.textContent="거래일을 불러오는 중입니다.";
    dates.disabled=true;cache.clear();
    try {
      try {index=await get("recent/index.json");}
      catch {
        // Direct local server deployments may not have the Pages build output.
        const recent=await get("latest_trades.json");
        for(const r of recent) {
          if(r.cancelled||!r.trade_date||!r.apt_name||!(r.price_manwon>0)||!(r.area_m2>0))continue;
          if(!cache.has(r.trade_date))cache.set(r.trade_date,{date:r.trade_date,rows:[]});
          cache.get(r.trade_date).rows.push([r.apt_name,r.region_name,r.dong,r.area_m2,r.floor,r.price_manwon]);
        }
        index={days:[...cache.keys()].sort().reverse().map(date=>({date,count:cache.get(date).rows.length})),capped:recent.length>=50000};
      }
      if(!index.days.length){count.textContent="현재 공개된 최근 실거래가 없습니다.";return;}
      dates.replaceChildren(...index.days.map(d=>new Option(`${d.date} · ${fmt(d.count)}건`,d.date)));
      dates.disabled=false;
      const updated=index.updated_at?new Date(index.updated_at).toLocaleDateString("sv-SE",{timeZone:"Asia/Seoul"}):"";
      $("feedSummary").textContent=`최근 계약 ${index.days[0].date}${updated?" · 공개 갱신 "+updated:""}${index.capped?" · 최근 5만 건 범위":""}`;
      await day();
    }catch{failure(init);}
  }
  panel.addEventListener("toggle",()=>{if(panel.open&&!started)init();});
  dates.onchange=day; query.oninput=sort.onchange=filter;
})();
