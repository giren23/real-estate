(() => {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[ch]);
  const link = (url, label, title = "") => {
    try {
      const u = new URL(url);
      if (u.protocol === "https:" && !u.username && !u.password) {
        return `<a href="${esc(u.href)}" target="_blank" rel="noopener noreferrer" title="${esc(title || label)}">${esc(label)} ↗</a>`;
      }
    } catch {}
    return esc(label);
  };
  const timestamp = s => esc(s.slice(0, 16).replace("T", " "));
  const tone = n => n > 0 ? "cn-up" : n < 0 ? "cn-down" : "";
  const pct = (v, unit = "%") => Number.isFinite(v)
    ? `<b class="${tone(v)}">${v > 0 ? "+" : ""}${v.toFixed(2)}${unit}</b>` : "미확인";
  const money = (val, currency) => currency === "KRW"
    ? `${val.toLocaleString("ko-KR")}원` : `$${val.toFixed(2)}`;
  const spark = p => {
    const history = p.history || [];
    if (history.length < 2 || history.some(v => !Number.isFinite(v.close))) return "";
    const values = history.map(v => v.close);
    const min = Math.min(...values), span = Math.max(...values) - min;
    const y = v => span ? 31 - 26 * (v - min) / span : 18;
    const points = values.map((v, i) => `${4 + 96 * i / (values.length - 1)},${y(v)}`).join(" ");
    const legend = history.map(v => `${v.date} ${money(v.close, p.currency)}`).join(" · ");
    return `<svg viewBox="0 0 104 36" role="img" aria-label="${esc(legend)}" class="cn-spark">
      <title>${esc(legend)}</title>
      <polyline points="${points}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="100" cy="${y(values[values.length-1])}" r="3" fill="currentColor"/>
    </svg>`;
  };
  const reaction = p => {
    if (p.status === "unavailable") return `<div class="cn-prices">종가 미확인 · 반응 판단 보류</div>`;
    const observed = p.status === "observed";
    return `<div class="cn-prices">
      <div class="cn-period">${observed ? "보도 후 첫 종가 · 해당 거래일 전체" : "보도 전 종가 · 보도 후 반응 확인 대기"}</div>
      <div class="cn-row"><div>
        <div class="cn-return">${pct(p.change)} <span>${money(p.previous,p.currency)} → ${money(p.close,p.currency)}</span></div>
        <div class="cn-dates">${esc(p.previous_session)} → ${esc(p.session)} · 현지</div>
      </div>${spark(p)}</div>
      <div class="cn-compare"><span>${esc(p.benchmark)} ${pct(p.benchmark_change)}</span><span>지수 대비 ${pct(p.spread,"%p")}</span></div>
    </div>`;
  };
  function card(c) {
    const p = c.price;
    return `<article class="company-card">
      <div class="cn-row"><h3>${esc(c.name)} <small>${c.market === "US" ? "미국" : "한국"} · ${esc(c.symbol.split(".")[0])}</small></h3><span class="cn-tag">${esc(c.theme)}</span></div>
      <p class="cn-story">${esc(c.summary)}</p>
      <div class="cn-source">${c.basis === "verified_reconstruction" ? "교차 검증" : "기사 요지"} · ${link(c.source,c.publisher || "기사 원문", c.headline)} · ${timestamp(c.published_at)} 보도</div>
      ${reaction(p)}
      <p><strong>영향 분석</strong> ${esc(c.path)}</p>
      <p><strong>다음 거래일</strong> ${esc(c.outlook)}</p>
      <details class="cn-more"><summary>1~4주 전망과 확인할 지표</summary>
        <dl>
          <dt class="cn-up">상승 조건</dt><dd>${esc(c.upside)}</dd>
          <dt class="cn-down">하락 위험</dt><dd>${esc(c.downside)}</dd>
          <dt>다음 확인</dt><dd>${esc(c.check)}</dd>
        </dl>
        <div class="cn-source">Yahoo Finance · ${link(p.stock_url,"종목 종가")} · ${link(p.index_url,p.benchmark)}</div>
      </details>
    </article>`;
  }
  const root = "https://giren23.github.io/real-estate/";
  async function read(path) {
    const bases = location.hostname === "giren23.github.io" ? [""] : [root, ""];
    for (const base of bases) {
      try {
        const response = await fetch(base + "content/" + path + ".json", {
          credentials:"omit", cache:"no-cache", referrerPolicy:"no-referrer", signal: AbortSignal.timeout(8000)
        });
        if (response.ok) return await response.json();
      } catch {}
    }
    return null;
  }
  const validDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= "2026-12-12";
  function comparison(node,data) {
    if (!node) return;
    node.hidden=false;
    const legacy=!data?.watch?.length;
    const rows=legacy?(data?.cards||[]).filter(c=>Number.isFinite(c.price?.close)).map(c=>({
      ...c.price,name:c.name,symbol:c.symbol,returns:{1:{change:c.price.change,spread:c.price.spread}}
    })):data.watch;
    if (!rows.length) {
      node.textContent="비교할 종가를 확인하지 못했습니다. 아래 시장 지표에서 관측일을 확인하세요.";
      return;
    }
    const stamp=data.watch_as_of||data.as_of;
    const days=legacy?[1]:[1,5,20,60];
    const stale=Date.now()-Date.parse(stamp)>36*3600000;
    node.innerHTML=`<header><h2>${legacy?'기사 기준 종가':'반도체 종목 비교'}</h2><small>${stale?'이전 자료 · ':''}${timestamp(stamp)} 집계</small></header>
      ${legacy?'':`<div class="pulse-period" role="group" aria-label="수익률 기간">${days.map(n=>`<button type="button" data-days="${n}">${n}일</button>`).join('')}</div>`}
      <div class="pulse-row pulse-head"><span>종목 · 기준일</span><span>종가</span><span>등락률</span><span>지수 대비</span></div>
      <div class="pulse-list" aria-live="polite"></div>
      <small>${legacy?'기사별로 비교한 거래일입니다. 최신 시세와 다를 수 있습니다.':'거래일 기준 · 한국 KOSPI, 미국 S&P 500 대비 · 종목을 누르면 지표를 볼 수 있습니다.'}</small>
      <details><summary>계산 기준과 출처</summary><p>Yahoo Finance 정규장 종가 기준, 배당 제외. 지수 대비는 같은 기간 종목과 지수의 수익률 차이입니다. ${legacy?'':'최근 6개월 이내 연속된 종가로 지수이동평균(EMA)과 상대강도지수(RSI, 와일더 방식)를 계산합니다. 분할·결측으로 표본이 부족하면 계산을 보류합니다.'}</p></details>`;
    const list=node.querySelector('.pulse-list');
    function draw(n) {
      const open=new Set([...list.querySelectorAll('details[open]')].map(el=>el.dataset.code));
      node.querySelectorAll('[data-days]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.days===n));
      list.innerHTML=rows.map(r=>{
        const ret=r.returns?.[n], available=Number.isFinite(r.close);
        const val=x=>Number.isFinite(x)?money(x,r.currency):'—';
        const lag=Date.parse(stamp)-Date.parse(r.session)>7*86400000;
        return `<details data-code="${esc(r.symbol)}" ${open.has(r.symbol)?'open':''}>
          <summary class="pulse-row"><span>${esc(r.name)}<small>${lag?'이전 ':''}${esc(r.session||'미확인')}</small></span>
            <span>${val(r.close)}</span><span>${pct(ret?.change)}</span><span>${pct(ret?.spread,'%p')}</span></summary>
          <div class="pulse-detail">${available && ret?`${esc(r.benchmark)} 대비 · ${esc(ret.start||r.previous_session)} ~ ${esc(r.session)}`:'비교 가능한 종가가 부족합니다.'}
          ${r.ema?`<div>EMA 9일 ${val(r.ema[9])} · 20일 ${val(r.ema[20])} · 60일 ${val(r.ema[60])}</div>
            <div>RSI 14일 ${esc(r.rsi??'—')} · 표본 ${esc(r.samples)}거래일</div>`:''}
          ${link('https://finance.yahoo.com/quote/'+encodeURIComponent(r.symbol)+'/history/','종가 확인')}</div></details>`;
      }).join('');
    }
    node.querySelectorAll('[data-days]').forEach(b=>b.onclick=()=>draw(+b.dataset.days));
    draw(days[0]);
  }
  async function render(node, day) {
    const live = day === "live";
    let data = await read("company-news/" + day);
    let fallback = false;
    if (!data && live) {
      const latest = (await read("investment-briefing/index"))?.pages?.[0]?.date;
      if (validDay(latest)) {
        day = latest;
        fallback = true;
        data = await read("company-news/" + day);
      }
    }
    if (live) comparison(document.getElementById("pulse"),data);
    if (!node || !data || !Array.isArray(data.cards) || !validDay(data.date) || (day !== "live" && day !== data.date)
        || !data.as_of?.startsWith(data.date + "T") || !Number.isFinite(Date.parse(data.as_of))) return;
    const cardStamp = data.cards_as_of || data.as_of;
    const stale = live && Date.now() - Date.parse(cardStamp) > 86400000;
    const cards = data.cards;
    const first = cards.slice(0,1);
    const opposite = cards.find(c => c.market !== first[0]?.market) || cards[1];
    if (opposite) first.push(opposite);
    const rest = cards.filter(c => !first.includes(c));
    node.innerHTML = `<div class="cn-row cn-title">
        <div><span>기업별 브리핑</span><h2>기업 뉴스와 주가 반응</h2></div>
        <span class="cn-asof">${stale ? "이전 자료 · " : ""}${fallback ? "보관본 · " : ""}${timestamp(cardStamp)} 한국시간 기준</span>
      </div>
      ${!cards.length ? "<p>최근 72시간 동안 검증 기준을 통과한 기업 뉴스가 없습니다.</p>" : `
        <p class="cn-note">등락률은 거래일 전체의 변화입니다. 보도 시각과 실제 사건 시각은 다를 수 있으며, 기사 하나로 주가 변동의 원인을 단정할 수 없습니다.</p>
        <div class="cn-grid">${first.map(card).join("")}</div>
        ${rest.length ? `<details class="cn-rest" ${live ? "" : "open"}>
          <summary>다른 기업 ${rest.length}곳 · ${rest.map(c => esc(c.name)).join(" · ")}</summary>
          <div class="cn-grid">${rest.map(card).join("")}</div></details>` : ""}
        <details class="cn-method"><summary>기사 선정과 등락률 계산 기준</summary>
          <p>최근 72시간 이내에 본문을 확보하거나 내용을 교차 검증한 기사에서 등록 종목과 관련된 대목을 선별합니다. 시장별 최대 3곳입니다. 기사와 집계 시각은 한국시간, 거래일은 거래소 현지 기준입니다.</p>
          <p>Yahoo Finance 정규장 종가를 마감 15분 이후에 확인합니다. 등락률은 (종가 ÷ 직전 종가 − 1) × 100, 지수 대비는 같은 기간의 종목 등락률에서 지수 등락률을 뺀 계산값입니다. 반올림 전 값으로 계산합니다. 미니 차트는 해당 종가까지 최대 6거래일입니다.</p>
          <p>보도 후 첫 종가가 없으면 보도 전 가격만 표시합니다. 영향 경로와 전망은 기사 유형과 가격 흐름에 따른 조건부 분석으로, 투자 권유가 아닙니다.</p>
        </details>`}`;
    node.hidden = false;
  }
  window.CompanyNews = {
    mountBriefing(day) {
      const summary = document.querySelector("#briefingContent .brief-summary");
      if (!summary || !validDay(day)) return;
      const section = document.createElement("section");
      section.hidden = true;
      section.className = "company-news";
      section.setAttribute("aria-label", "기업 뉴스와 주가 반응");
      summary.after(section);
      render(section, day).catch(() => { section.hidden = true; });
    }
  };
  const market = document.getElementById("companyNews");
  if (market || document.getElementById("pulse")) render(market, "live").catch(() => { if(market) market.hidden = true; comparison(document.getElementById("pulse"),null); });
})();
