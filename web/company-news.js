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
    if (!data || !Array.isArray(data.cards) || !validDay(data.date) || (day !== "live" && day !== data.date)
        || !data.as_of?.startsWith(data.date + "T") || !Number.isFinite(Date.parse(data.as_of))) return;
    const stale = live && Date.now() - Date.parse(data.as_of) > 86400000;
    const cards = data.cards;
    const first = cards.slice(0,1);
    const opposite = cards.find(c => c.market !== first[0]?.market) || cards[1];
    if (opposite) first.push(opposite);
    const rest = cards.filter(c => !first.includes(c));
    node.innerHTML = `<div class="cn-row cn-title">
        <div><span>기업별 브리핑</span><h2>기업 뉴스와 주가 반응</h2></div>
        <span class="cn-asof">${stale ? "이전 자료 · " : ""}${fallback ? "보관본 · " : ""}${timestamp(data.as_of)} 한국시간 기준</span>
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
  if (market) render(market, "live").catch(() => { market.hidden = true; });
})();
