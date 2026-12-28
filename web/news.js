(() => {
  "use strict";
  const $ = id => document.getElementById(id), esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
  const safe = value => { try { const url = new URL(value, location.origin); return /^https?:$/.test(url.protocol) ? url.href : "#"; } catch { return "#"; } };
  const dialog=$("editorialDialog"), article=$("editorialArticle"); let items=[],archives=[],recoveryQueue=[],currentPage=1,activeCategory="",activeSource="",activeRegion="";
  const categories=["전체","증시","금리·채권","환율","원자재","산업·기업","거시경제","부동산","가상자산"];
  const isAdministrativeNotice=item=>/\b(?:net\s+asset\s+value(?:\(s\))?|nav\s+per\s+share|dealing\s+date|ucits\s+etf|regulatory\s+announcement)\b/i.test(`${item.title||""} ${item.summary||""}`);
  const fallbackScore=item=>{const text=`${item.title||""} ${(item.tags||[]).join(" ")}`.toLowerCase(),core=["증시","금리·채권","환율","원자재"].includes(item.category||item.tags?.[0]),keywords=["기준금리","연준","환율","국채","물가","고용","gdp","관세","수출","실적","코스피","코스닥","나스닥","유가","원유","반도체","대출 규제","세제"],noise=["화재","사망","숨져","대피","홍수","실종","범죄"];return 11+(core?14:8)+Math.min(18,keywords.filter(k=>text.includes(k)).length*3)+(noise.some(k=>text.includes(k))?-32:0);};
  const isRateDecision=item=>/(?:기준금리|정책금리|연준|한은|한국은행).{0,28}(?:인상|인하|동결|올렸|내렸)|금리.{0,18}(?:인상 결정|인하 결정|동결 결정|올렸다|내렸다)/i.test(item.title||"");
  const isImportant=item=>item.important===true||(item.important===undefined&&(isRateDecision(item)||Number(item.importance_score||fallbackScore(item))>=28));
  const publishedTimeOf=item=>item.published_time||item.sources?.[0]?.published_time||item.sources?.[0]?.published_at||item.date||"";
  const displayTime=value=>{const raw=String(value||"");const match=raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:T|\s)(\d{2}):(\d{2})/);return match?`${match[1]}.${match[2]}.${match[3]} ${match[4]}:${match[5]}`:raw?`${raw.replaceAll("-",".")} · 시간 미제공`:"시간 미제공";};
  const statusBadge=item=>item.title_match_status==="similar_article_verified"?'<small class="news-status-badge similar">유사기사</small>':item.article_body_status==="unavailable"?'<small class="news-status-badge unverified">미확인</small>':item.article_body_status==="verified_excerpt"?'<small class="news-status-badge excerpt">본문 일부</small>':["translation_unavailable","translation_unverified"].includes(item.translation_status)?'<small class="news-status-badge excerpt">번역 미완료</small>':"";
  // One publication rule: the server writes detail_visible (is_publishable_detail).
  // Older payloads without it fall back to the same status/gate rule. Length or
  // paragraph counts never make an unverified article visible.
  const PUBLISHABLE_BODY=["full_text","verified_excerpt","verified_reconstruction"];
  const canShow=item=>typeof item.detail_visible==="boolean"?item.detail_visible:!(item.quality_gate&&item.quality_gate.passed===false)&&item.publication_status==="detail"&&PUBLISHABLE_BODY.includes(item.article_body_status);
  const OVERRIDE_LOCKED=new Set(["id","article_body_status","publication_status","detail_visible","quality_gate","identity_check"]);
  const defaultArchivePage=(archives,verifiedFile,requested)=>{const fallback=Math.max(1,archives.findIndex(row=>row.file===verifiedFile)+1),selected=requested===null?fallback:(Number(requested)||1);return Math.min(Math.max(1,Math.trunc(selected)),Math.max(1,archives.length));};
  const applyOverride=(item,override)=>{if(!override)return item;const content=Object.fromEntries(Object.entries(override).filter(([key])=>!OVERRIDE_LOCKED.has(key)));const manualVerified=override.manual_verified===true&&(override.sources||[]).some(source=>/^https:\/\//i.test(String(source.url||"")));return {...item,...content,manual_override:true,...(manualVerified?{article_body_status:"verified_reconstruction",publication_status:"detail",detail_visible:true}:{})};};
  const categoryOf=item=>item.category||(item.tags||[])[0]||"거시경제";
  const sourceOf=item=>item.publisher||item.sources?.[0]?.publisher||(item.tags||[])[1]||"원문";
  const regionOf=item=>item.region||"domestic",regionLabel={domestic:"국내",us:"미국",global:"글로벌"};
  function preview(item) {
    const line=NewsDigest.digest(item);
    return line?`<span><b class="digest-label">${line.label}</b> ${esc(line.text)}</span>`:"";
  }
  function related(item) {
    if(!item.related?.length)return "";
    const buttons=item.related.map(r=>`<button type="button" data-id="${esc(r.id)}">${esc(sourceOf(r))} · ${esc(r.title)}</button>`).join("");
    return `<details class="related"><summary>유사 기사 ${item.related.length}건</summary>${buttons}</details>`;
  }
  const card = item => `<article class="news-archive-card"><time datetime="${esc(publishedTimeOf(item))}">${esc(displayTime(publishedTimeOf(item)))}</time><div class="news-archive-body"><div class="news-card-taxonomy"><button type="button" data-region="${esc(regionOf(item))}">${esc(regionLabel[regionOf(item)]||"국내")}</button><button type="button" data-category="${esc(categoryOf(item))}">#${esc(categoryOf(item))}</button><button type="button" data-source="${esc(sourceOf(item))}">${esc(sourceOf(item))}</button></div><button type="button" class="news-title-button" data-id="${esc(item.id)}"><strong>${isImportant(item)?'<span class="important-prefix">[중요]</span> ':''}${esc(item.title)} ${statusBadge(item)}</strong>${preview(item)}</button>${related(item)}</div></article>`;
  const detail = item => window.EditorialReport ? window.EditorialReport.render(item,{kind:"news"}) : `<header class="editorial-article-head"><h2 id="editorialDialogTitle">${esc(item.title)}</h2><p>${esc(item.summary)}</p></header>`;
  const pager=window.SitePager, params=new URLSearchParams(location.search);
  let articlePage=pager.clamp(params.get("list"),Number.MAX_SAFE_INTEGER), pageSize=10, queuePage=1;
  const queryInput=$("newsSearch"), grid=$("newsGrid");
  const order=$("newsOrder"),similar=$("similarNews");
  if(["focus","recent","score"].includes(params.get("order"))) order.value=params.get("order");
  similar.checked=params.get("group")!=="0";
  order.onchange=similar.onchange=filterChanged;
  function href(page, list=1) {
    const values=new URLSearchParams({page:String(page)});
    if (archives[page-1]?.date) values.set("date",archives[page-1].date);
    if (list>1) values.set("list",String(list));
    if (activeRegion) values.set("region",activeRegion);
    if (activeCategory) values.set("category",activeCategory);
    if (activeSource) values.set("source",activeSource);
    if (queryInput.value.trim()) values.set("q",queryInput.value.trim());
    if (pageSize!==10) values.set("size",String(pageSize));
    if(order.value!=="focus") values.set("order",order.value);
    if(!similar.checked) values.set("group","0");
    return "?"+values;
  }
  function pageLinks() {
    pager.mount($("newsPaginationTop"),archives.length,currentPage,{
      href:page=>href(page),description:page=>archives[page-1]?.date,jump:true
    });
  }
  function categoryChips() {
    $("newsCategories").innerHTML=categories.map(category=>{
      const value=category==="전체"?"":category,selected=activeCategory===value;
      return `<button type="button" data-filter-category="${esc(value)}" aria-pressed="${selected}" class="${selected?"active":""}">${esc(category)}</button>`;
    }).join("");
  }
  function render(sync=true) {
    const query=queryInput.value.trim().toLocaleLowerCase("ko");
    const matches=items.filter(item=>(!activeRegion||regionOf(item)===activeRegion)
      &&(!activeCategory||categoryOf(item)===activeCategory)&&(!activeSource||sourceOf(item)===activeSource)
      &&(!query||[item.title,item.summary,item.core_summary,item.article_summary,item.eyebrow,sourceOf(item),...(item.tags||[])].join(" ").toLocaleLowerCase("ko").includes(query)));
    const filtered=NewsDigest.rank(matches,order.value,similar.checked);
    const page=pager.slice(filtered,articlePage,pageSize);
    articlePage=page.current;
    const filters=[regionLabel[activeRegion],activeCategory,activeSource,query&&`“${queryInput.value.trim()}”`].filter(Boolean);
    $("newsActiveFilter").textContent=filters.join(" · ")||"전체 기사";
    $("newsReset").hidden=!filters.length;
    $("newsCount").textContent=`${archives[currentPage-1]?.date||""} 수집 · 상세 ${items.length.toLocaleString()}건${filters.length?` · 검색 ${matches.length.toLocaleString()}건`:""}${filtered.length?`${filtered.length<matches.length?` · ${filtered.length}묶음`:""} · ${page.start}–${page.end}번째`:""}`;
    grid.innerHTML=filtered.length?page.rows.map(card).join(""):`<p class="news-empty">${items.length?"선택한 날짜에 조건과 맞는 기사가 없습니다. 필터를 초기화하거나 날짜를 변경해 주세요.":"이 날짜에는 본문 검증을 통과한 기사가 없습니다. 다른 날짜를 선택해 주세요."}</p>`;
    pager.mount($("newsPaginationBottom"),page.total,articlePage,{
      label:"기사 목록",href:n=>href(currentPage,n),change:n=>{articlePage=n;render();pager.reveal($("newsCount"));}
    });
    pageLinks();
    if (sync) history.replaceState(null,"",href(currentPage,articlePage));
  }
  function filterChanged() { articlePage=1;categoryChips();render(); }
  $("newsCategories").onclick=event=>{
    const button=event.target.closest("[data-filter-category]");
    if (!button) return;
    activeCategory=button.dataset.filterCategory;activeSource="";
    filterChanged();
    $("newsCategories").querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
  };
  grid.onclick=event=>{
    const button=event.target.closest("button");
    if (!button) return;
    if (button.dataset.id) {
      const item=items.find(row=>row.id===button.dataset.id);
      if (!item) return;
      article.innerHTML=detail(item);
      dialog.showModal();dialog.scrollTop=0;article.scrollTop=0;
      document.body.classList.add("dialog-open");
      return;
    }
    if (button.dataset.region) activeRegion=activeRegion===button.dataset.region?"":button.dataset.region;
    if (button.dataset.category) activeCategory=activeCategory===button.dataset.category?"":button.dataset.category;
    if (button.dataset.source) activeSource=activeSource===button.dataset.source?"":button.dataset.source;
    filterChanged();pager.reveal($("newsCategories"));
  };
  function renderRecoveryQueue() {
    const panel=$("newsRecoveryQueue"),rows=$("newsRecoveryRows");
    panel.hidden=!recoveryQueue.length;
    $("newsRecoveryCount").textContent=`${recoveryQueue.length.toLocaleString()}건`;
    if (!panel.open) return;
    const result=pager.slice(recoveryQueue,queuePage,10);
    rows.innerHTML=result.rows.map(item=>`<article><div><b>${esc(item.title)}</b><span>${esc(item.publisher||"출처 미확인")} · ${esc(item.date||"")} · ${esc(item.error||"본문 확인 대기")}</span></div><nav>${(item.search_links||[]).map(link=>`<a href="${esc(safe(link.url))}" target="_blank" rel="noopener noreferrer">${esc(link.label||"제목 검색")} ↗</a>`).join("")}</nav></article>`).join("");
    pager.mount($("recoveryPager"),result.total,result.current,{change:n=>{queuePage=n;renderRecoveryQueue();pager.reveal(panel);}});
  }
  $("newsRecoveryQueue").ontoggle=renderRecoveryQueue;
  dialog.querySelector(".editorial-dialog-close").onclick=()=>dialog.close();
  dialog.onclick=e=>{if(e.target===dialog)dialog.close();};
  dialog.onclose=()=>document.body.classList.remove("dialog-open");
  async function load() {
    const [response,overrides]=await Promise.all([
      fetch("content/news/archive-list.json?v=1",{cache:"no-store"}).then(r=>r.ok?r:fetch("content/news/index.json?v=13",{cache:"no-store"})),
      fetch("content/news/domestic-overrides.json?v=4",{cache:"no-store"}).then(r=>r.ok?r.json():{}).catch(()=>({}))
    ]);
    if(!response.ok)throw Error("뉴스를 불러오지 못했습니다.");
    const data=await response.json(),overrideById=new Map((overrides.items||[]).map(item=>[item.id,item]));
    const apply=item=>applyOverride(item,overrideById.get(item.id));
    archives=data.archives||[];recoveryQueue=data.recovery_queue||[];
    const requested=params.get("date"), found=archives.findIndex(row=>row.date===requested);
    if (requested && found<0) {
      $("newsDelay").hidden=false;
      $("newsDelay").textContent="선택한 날짜에 보관된 기사가 없습니다. 아래에 최근 수집일을 표시합니다.";
    }
    currentPage=found>=0?found+1:defaultArchivePage(archives,data.latest_verified_archive,requested?null:params.get("page"));
    activeCategory=categories.includes(params.get("category"))?params.get("category"):"";
    activeRegion=Object.hasOwn(regionLabel,params.get("region"))?params.get("region"):"";
    activeSource=params.get("source")||"";
    if ([10,20,50].includes(Number(params.get("size")))) pageSize=Number(params.get("size"));
    $("newsSize").value=String(pageSize);
    queryInput.value=params.get("q")||"";
    queryInput.hidden=!queryInput.value;
    $("newsSearchToggle").setAttribute("aria-expanded",String(!queryInput.hidden));
    const date=$("newsDay");
    date.replaceChildren(...archives.map((a,i)=>new Option(a.date,String(i+1))));
    date.value=String(currentPage);date.disabled=!archives.length;
    date.onchange=()=>location.assign(href(Number(date.value)));
    const archive=archives[currentPage-1];
    $("newsUpdated").textContent=`${archives.length}일 보관 · 전체 ${Number(data.total_articles||0).toLocaleString()}건 · 상세 ${Number(data.detailed_articles||0).toLocaleString()}건`;
    const newest=archives[0]?.date||"";
    if (newest && Date.now()-Date.parse(newest+"T23:59:59+09:00")>36*3600000) {
      $("newsDelay").hidden=false;
      $("newsDelay").textContent=`최근 수집일은 ${newest}입니다. 이후 뉴스는 아직 반영되지 않았습니다.`;
    }
    pageLinks();renderRecoveryQueue();
    let records=data.items||[];
    if (archive) {
      const day=await fetch(`content/news/${encodeURIComponent(archive.file)}?v=13`,{cache:"no-store"});
      if(!day.ok)throw Error("선택한 날짜의 뉴스를 불러오지 못했습니다. 다른 날짜를 선택해 주세요.");
      const payload=await day.json();
      if (payload.date!==archive.date) throw Error("기사 날짜 목록과 파일이 일치하지 않습니다. 새로고침해 주세요.");
      records=payload.items||[];
    }
    items=records.map(apply).filter(canShow).filter(item=>!isAdministrativeNotice(item));
    items.sort((a,b)=>Number(isImportant(b))-Number(isImportant(a))||
      String(publishedTimeOf(b)).localeCompare(String(publishedTimeOf(a))));
    categoryChips();render(false);
  }
  $("newsSize").onchange=()=>{pageSize=Number($("newsSize").value);filterChanged();};
  queryInput.oninput=()=>{articlePage=1;render();};
  $("newsReset").onclick=()=>{queryInput.value="";activeRegion="";activeCategory="";activeSource="";filterChanged();};
  $("newsSearchToggle").onclick=()=>{
    queryInput.hidden=!queryInput.hidden;
    $("newsSearchToggle").setAttribute("aria-expanded",String(!queryInput.hidden));
    if (!queryInput.hidden) {queryInput.focus();return;}
    queryInput.value="";filterChanged();
  };
  queryInput.addEventListener("keydown",event=>{if(event.key==="Escape"){event.preventDefault();$("newsSearchToggle").click();$("newsSearchToggle").focus();}});
  load().catch(error=>{grid.innerHTML=`<p class="news-empty">${esc(error.message)}</p>`;if(!archives.length)$("newsUpdated").textContent="목록 불러오기 실패";});
})();
