(() => {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
  const orderedSections = sections => {
    const preferredOrder = ["verdict", "us", "kr", "sectors", "kr-top5", "us-top5", "hynix", "risk", "action", "core", "events", "world"];
    const rank = new Map(preferredOrder.map((id, index) => [id, index]));
    return [...(sections || [])].sort((left, right) => (rank.get(left.id) ?? preferredOrder.length) - (rank.get(right.id) ?? preferredOrder.length));
  };
  const metricHtml = metric => `<div class="brief-metric"><span>${esc(metric.label)}</span><b>${esc(metric.value)}</b><em class="${esc(metric.tone || "flat")}">${esc(metric.change)}</em><small>기준일 ${esc(metric.date)}</small></div>`;
  const newsHtml = news => (news || []).map(item => `<article><time>${esc(item.publisher || "출처 미상")}${item.important ? " · [중요]" : ""}</time><h3>${item.url ? `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a>` : esc(item.title)}</h3>${item.url ? `<a class="brief-source-link" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">원문 보기 →</a>` : ""}</article>`).join("");
  const detailHtml = section => (section.details || []).map(paragraph => `<p class="brief-detail">${esc(paragraph)}</p>`).join("");
  const rankingsHtml = rankings => (rankings || []).map(group => `<div class="brief-rankings"><article><b>${esc(group.market || "관심 종목")}</b><ol>${(group.items || []).map(item => `<li><strong>${esc(item.name)}</strong><span>${esc(item.description)}</span><small>${esc(item.reason)}</small></li>`).join("")}</ol></article></div>`).join("");
  const renderSection = section => `<section class="brief-card"><div class="brief-card-head"><div><h2>${esc(section.title)}</h2><p>${esc(section.subtitle || "핵심 총평")}</p></div></div><p class="brief-section-summary">${esc(section.summary || "자료 준비 중")}</p>${detailHtml(section)}${rankingsHtml(section.rankings)}${(section.metrics || []).length ? `<div class="brief-metrics">${section.metrics.map(metricHtml).join("")}</div>` : ""}${(section.checks || []).length ? `<ul class="brief-checks">${section.checks.map(check => `<li>${esc(check)}</li>`).join("")}</ul>` : ""}${(section.scenarios || []).length ? `<div class="brief-scenarios">${section.scenarios.map(scenario => `<article><span>${esc(scenario.label)}</span><b>${esc(scenario.title)}</b><p>${esc(scenario.body)}</p></article>`).join("")}</div>` : ""}</section>`;
  const render = data => {
    $("#briefingDate").textContent = data.date;
    $("#briefingContent").innerHTML = `<section class="brief-card brief-summary"><div><span>MARKET BRIEF</span><h2>${esc(data.title)}</h2><p>${esc(data.schema_version===4?"수집한 시장 지표와 고정 관심종목을 정리했습니다. 지표마다 기준일이 다를 수 있습니다.":data.summary || "시장 지표와 주요 뉴스를 정리한 오전 브리핑입니다.")}</p></div><strong>${esc(data.date)} 발행분</strong></section><div class="briefing-outline">${orderedSections(data.sections).map(renderSection).join("")}</div><p class="brief-disclaimer">${esc(data.disclaimer)}</p>`;
  };
  async function init() {
    const indexResponse = await fetch(`content/investment-briefing/index.json?v=${Date.now()}`, { cache: "no-store" });
    if (!indexResponse.ok) throw new Error("브리핑 목록을 불러오지 못했습니다.");
    const index = await indexResponse.json(), pages = index.pages || [];
    if (!pages.length) throw new Error("아직 생성된 투자 브리핑이 없습니다.");
    const pageUrl = n => `?page=${n}&date=${encodeURIComponent(pages[n-1].date)}`;
    const params=new URLSearchParams(location.search), target=params.get("date");
    const active = target ? pages.findIndex(day=>day.date===target)+1 : SitePager.clamp(params.get("page"),pages.length);
    if(!active)throw Error("선택한 날짜의 브리핑이 없습니다. 오늘의 투자 브리핑을 눌러 최근 날짜를 확인하세요.");
    const dates=$("#briefingDay");
    dates.replaceChildren(...pages.map((row,i)=>new Option(row.date,String(i+1))));
    dates.value=String(active);dates.disabled=false;
    dates.onchange=()=>location.assign(pageUrl(dates.value));
    for (const selector of ["#briefingPaginationTop","#briefingPaginationBottom"]) {
      SitePager.mount($(selector),pages.length,active,{href:pageUrl,description:n=>pages[n-1].date});
    }
    const response = await fetch(`content/investment-briefing/${encodeURIComponent(pages[active - 1].file)}?v=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw new Error("선택한 날짜의 브리핑을 불러오지 못했습니다.");
    const payload=await response.json();
    if(payload.date!==pages[active-1].date) throw Error("선택한 날짜와 브리핑이 일치하지 않습니다.");
    const datesUsed=(payload.sections||[]).flatMap(section=>section.metrics||[]).map(m=>m.date).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const freshest=datesUsed.at(-1), warning=$("#briefingFreshness");
    if(freshest && Date.parse(payload.date)-Date.parse(freshest)>3*86400000){
      warning.hidden=false;
      warning.textContent=`이 브리핑에 사용된 가장 최근 지표는 ${freshest} 기준입니다. 발행일과 시세 기준일이 다릅니다.`;
    }
    const stale=[...new Set((payload.sections||[]).flatMap(section=>section.metrics||[])
      .filter(m=>Date.parse(payload.date)-Date.parse(m.date)>7*86400000)
      .map(m=>m.label+" ("+m.date+")"))];
    if(stale.length && warning.hidden){
      warning.hidden=false;
      warning.textContent="발행일보다 7일 넘게 이전에 관측된 지표가 있습니다. "+stale.slice(0,3).join(" · ")+(stale.length>3?` 외 ${stale.length-3}개`:"");
    }
    for(const section of payload.sections||[]){
      if(!["kr-top5","us-top5"].includes(section.id))continue;
      section.title=section.title.replace("관심종목 TOP 5","고정 관심종목 5개");
      section.subtitle="고정 관찰 목록 · 순서는 수익률이나 거래량 순위와 무관합니다.";
    }
    render(payload);
    window.CompanyNews?.mountBriefing(payload.date);
    const dateLink=document.createElement("a");
    dateLink.className="brief-news-link";
    dateLink.href="news.html?date="+encodeURIComponent(payload.date);
    dateLink.textContent="발행일에 수집한 뉴스 보기 →";
    $(".brief-summary>div").append(dateLink);
    $("#briefingStatus").hidden = true;
  }
  init().catch(error => { $("#briefingStatus").classList.add("error"); $("#briefingStatus").textContent = error.message; });
})();
