// Operates only on archive entries that passed the existing publication filter.
(() => {
  "use strict";
  const norm=s=>String(s||"").toLowerCase().replace(/[\s\p{P}]/gu,"");
  const tokens=s=>new Set(String(s||"").toLowerCase().match(/[가-힣a-z0-9.]{2,}/gu)||[]);
  const time=i=>Date.parse(i.published_time||i.date)||0;
  const keyEvent=/기준금리|금리.{0,8}(?:동결|인상|인하)|영업이익|실적|배당|자사주|공급계약|수출.{0,4}규제|분양가|주담대|대출.{0,4}규제|재건축|실거래가|소비자물가|고용지표/i;
  const tentative=/전망|예상|추정|예측|가능성|관측|검토|목표주가|목표가|미확정|할 것|예정|우려|설에/;
  const score=i=>Number(i.importance_score)||0;
  const weight=i=>score(i)+12*Number(keyEvent.test(i.title))+6*Number(i.important===true)
    +4*Number(i.article_body_status==='full_text')-16*Number(i.article_body_status==='verified_excerpt')
    -12*Number(i.title_match_status==='similar_article_verified')-18*Number(i.translation_status?.includes('unverified')===true);
  function similar(a,b) {
    if(a.id && a.id===b.id) return true;
    if(!a.title || !b.title || a.category!==b.category || a.region!==b.region) return false;
    const markers=s=>(s.match(/[+−-]?\d+(?:[.,]\d+)*%?|상승|하락|인상|인하|동결|증가|감소|급등|급락|부인|확정|취소|철회|정정|반박|검토|전망/g)||[]).sort().join('|');
    if(markers(a.title)!==markers(b.title)) return false;
    if(norm(a.title)===norm(b.title)) return true;
    const x=tokens(a.title),y=tokens(b.title);
    if(Math.min(x.size,y.size)<5) return false;
    const overlap=[...x].filter(t=>y.has(t)).length;
    return overlap/(x.size+y.size-overlap)>=.78;
  }
  function rank(items,order='focus',group=true) {
    const value=order==='recent'?time:order==='score'?score:weight;
    const sorted=[...items].sort((a,b)=>value(b)-value(a)||time(b)-time(a));
    if(!group)return sorted;
    const out=[];
    for(const item of sorted) {
      const match=out.find(row=>similar(item,row));
      if(match)match.related.push(item);
      else out.push({...item,related:[]});
    }
    return out;
  }
  function digest(item) {
    const lines=Array.isArray(item.article_summary)?item.article_summary:[];
    const candidates=[...lines,item.core_summary,item.summary].filter(x=>typeof x==='string')
      .flatMap(x=>x.split(/(?<=[.!?。])\s+|\n+/)).map(s=>s.trim())
      .filter(s=>s.length>=14 && s.length<=190 && norm(s)!==norm(item.title) && !/^(?:자료사진|저작권|무단|사진[= ]|관련 기사)/.test(s));
    const headline=tokens(item.title);
    function relevance(s){
      return Math.min(3,[...tokens(s)].filter(t=>headline.has(t)).length)*3
        +4*Number(/\d[\d,.]*\s*(?:%|원|조|억|만|배|건|가구|bp)/i.test(s))
        +2*Number(keyEvent.test(s))-Number(s.length>120);
    }
    const text=candidates.sort((a,b)=>relevance(b)-relevance(a))[0];
    if(!text)return null;
    const label=tentative.test(text)?'전망·검토':/발표했|공시했|결정했/.test(text)?'발표 보도':'기사 요지';
    return {text,label};
  }
  globalThis.NewsDigest={rank,digest,similar};
})();
