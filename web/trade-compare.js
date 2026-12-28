(() => {
  "use strict";
  const escape = text => String(text).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
  const today = () => new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'});
  const day = date => Date.parse(date+'T00:00:00Z')/86400000;
  const amount = v => v == null ? '자료 없음' : v.toLocaleString('ko-KR',{maximumFractionDigits:5})+'억';
  function compare(trades,area,asOf) {
    const end=day(asOf), periods=[[],[]];
    for(const t of trades) {
      const age=end-day(t.trade_date), price=Number(t.price_manwon)>0?Number(t.price_manwon)/10000:Number(t.price_eok);
      if(t.cancelled || +t.area_m2!==+area || !Number.isFinite(price) || price<=0 || !(age>=0 && age<180)) continue;
      periods[Math.floor(age/90)].push(price);
    }
    const [now,prev]=periods.map(values=>{
      values.sort((a,b)=>a-b);
      const n=values.length;
      return {n,median:n?(values[(n-1)>>1]+values[n>>1])/2:null,min:values[0],max:values.at(-1)};
    });
    return {now,prev,change:Math.min(now.n,prev.n)>=3?(now.median/prev.median-1)*100:null};
  }
  function coverage(status,code,asOf) {
    if(status===undefined)return ''; // Local data has a separate collection process.
    if(status===null)return '공개 자료 수집 상태 확인 중';
    const since=new Date((day(asOf)-179)*86400000).toISOString().slice(0,7).replace('-','');
    const until=asOf.slice(0,7).replace('-','');
    const months=(status.requested_months||[]).filter(m=>m>=since && m<=until);
    if(!months.length || !Array.isArray(status.region_months))return '최근 수집 상태 미확인';
    const rows=status.region_months.filter(r=>String(r.lawd_cd)===String(code));
    const missing=months.filter(m=>!rows.some(r=>r.deal_ym===m && r.status==='ok'));
    if(missing.length)return '수집 미완료 · '+missing.map(m=>m.slice(0,4)+'.'+m.slice(4)).join(', ')+' · 이전 자료가 포함될 수 있습니다.';
    if(!months.includes(until) || day(asOf)-day(String(status.generated_at||'').slice(0,10))>3)
      return '이번 달 자료 갱신 지연';
    return '';
  }
  function render(series,groups,status) {
    if(!series.length) return '';
    const asOf=today(), seen=new Set(), cards=[];
    for(const s of series) {
      const key=JSON.stringify([s.key,+s.area]), group=groups.find(g=>g.key===s.key);
      if(!group || !Number(s.area) || seen.has(key)) continue;
      seen.add(key);
      const {now,prev,change:raw}=compare(group.trades||[],s.area,asOf);
      const note=coverage(status,group.lawd_cd,asOf);
      const change=note?null:raw;
      const delta=change==null?'비교 보류':(change>0?'+':'')+change.toFixed(1)+'%';
      cards.push(`<article><header><b>${escape(group.apt_name)} · 전용 ${+s.area}㎡</b><strong class="${change>0?'gain':change<0?'loss':''}">${delta}</strong></header>
        ${note?`<small role="status" class="loss">${escape(note)}</small>`:''}
        <div><span>최근 90일 · ${now.n}건<b>${amount(now.median)}</b></span><span>직전 90일 · ${prev.n}건<b>${amount(prev.median)}</b></span></div>
        ${now.n>1?`<small>최근 거래 범위 ${amount(now.min)} ~ ${amount(now.max)}</small>`:''}</article>`);
    }
    return cards.length?`<section class="trade-compare"><h3>같은 면적 실거래 중위가</h3><div>${cards.join('')}</div>
      <p>${asOf} 기준 · 국토부 계약일별 상세 자료에서 해제 건 제외. 두 기간 모두 3건 이상일 때만 변동률을 표시합니다. 신고 지연, 층·동 차이 및 수집 범위에 따라 달라질 수 있습니다.</p></section>`:'';
  }
  globalThis.TradeCompare={compare,render,coverage};
})();
