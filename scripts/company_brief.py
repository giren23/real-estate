"""Public company-news brief. Uses screened archive summaries and completed daily bars only."""
from __future__ import annotations

import argparse
import json
import math
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time, timedelta
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "web" / "content"
KST = ZoneInfo("Asia/Seoul")
NY = ZoneInfo("America/New_York")
# Only explicit, unambiguous issuer mappings. A headline cannot supply a quote URL.
NAMES = {
    "NVDA": "엔비디아", "AVGO": "브로드컴", "AMD": "AMD", "INTC": "인텔", "MU": "마이크론",
    "QCOM": "퀄컴", "TSM": "TSMC", "ASML": "ASML", "AAPL": "애플", "GOOGL": "알파벳|구글",
    "MSFT": "마이크로소프트", "META": "메타플랫폼스|메타플랫폼", "AMZN": "아마존",
    "NFLX": "넷플릭스", "ORCL": "오라클", "CRM": "세일즈포스", "PLTR": "팔란티어",
    "TSLA": "테슬라", "RIVN": "리비안", "F": "포드자동차", "GM": "제너럴모터스",
    "JPM": "JP모건체이스|JP모건", "GS": "골드만삭스", "BAC": "뱅크오브아메리카",
    "WMT": "월마트", "COST": "코스트코", "KO": "코카콜라", "SBUX": "스타벅스",
    "BA": "보잉", "CAT": "캐터필러", "GEV": "GE버노바", "XOM": "엑슨모빌", "CVX": "셰브론",
    "LLY": "일라이릴리|일라이 릴리", "PFE": "화이자", "UNH": "유나이티드헬스",
    "COIN": "코인베이스", "BTDR": "비트디어", "MSTR": "마이크로스트래티지",
    "005930.KS": "삼성전자", "000660.KS": "SK하이닉스|에스케이하이닉스", "005380.KS": "현대차|현대자동차",
    "000270.KS": "기아", "035420.KS": "네이버|NAVER", "035720.KS": "카카오",
    "373220.KS": "LG에너지솔루션", "006400.KS": "삼성SDI", "096770.KS": "SK이노베이션",
    "068270.KS": "셀트리온", "207940.KS": "삼성바이오로직스", "005490.KS": "포스코홀딩스",
    "105560.KS": "KB금융", "055550.KS": "신한지주", "012450.KS": "한화에어로스페이스",
    "042660.KS": "한화오션", "329180.KS": "HD현대중공업", "034020.KS": "두산에너빌리티",
    "267260.KS": "HD현대일렉트릭", "066570.KS": "LG전자",
    "079940.KQ": "가비아", "950160.KQ": "코오롱티슈진", "247540.KQ": "에코프로비엠",
    "086520.KQ": "에코프로", "196170.KQ": "알테오젠", "042700.KS": "한미반도체",
}
PATTERNS = {
    code: re.compile(r"(?<![A-Za-z0-9가-힣])(?:" + aliases + r")(?=$|[^A-Za-z0-9가-힣]|은|는|이|가|의|도|와|과|를|을|에|로|측|株)", re.I)
    for code, aliases in NAMES.items()
}
BENCHMARKS = {"^GSPC": "S&P 500", "^KS11": "KOSPI", "^KQ11": "KOSDAQ"}

# Each hypothesis has a mechanism, a confirming condition and a contrary condition.
THESIS = [
    (r"소송|피소|기소|벌금|혐의|유출|조사 착수", "법적 위험",
     "배상액과 대응 비용이 현금흐름을 좌우합니다. 관계사 사건은 상장사의 부담 범위부터 확인해야 합니다.",
     "책임 범위가 제한되면 불확실성 완화", "배상 의무나 충당금이 현실화되면 이익 하향 압력", "공시의 소송 금액과 충당금"),
    (r"임상.{0,20}(실패|중단|미충족)|허가.{0,6}(거절|반려)", "임상 차질",
     "제품 출시가 늦어지면 개발비 회수 가능성이 낮아지고 추가 자금이 필요할 수 있습니다.",
     "대체 허가 경로나 자금 확보가 확인되면 불확실성 완화", "개발비 손상이나 조기 상환으로 자금 부담 증가", "회사 공시의 후속 시험 계획과 상환 일정"),
    (r"임상|신약|FDA|품목허가", "임상·허가",
     "허가 일정은 제품 매출의 시작 시점과 추가 연구비 부담을 바꿉니다.",
     "유효성 입증과 허가 일정 구체화 시 기대 회복", "시험 지연·손상차손·추가 증자 시 부담", "임상 결과 공시와 현금 소진 속도"),
    (r"유상증자|전환사채|주식병합|자사주|소각|배당금", "자본 정책",
     "주식 수와 현금 유출입을 같이 봐야 주당 가치를 판단할 수 있습니다.",
     "조달 자금의 수익이 희석 부담을 넘거나 소각이 확정되면 긍정적", "추가 발행이나 조달 비용 확대 시 부담", "발행·소각 수량과 실제 납입일"),
    (r"채굴|비트코인 매도", "채굴·현금화",
     "채굴량이 같아도 매도 단가와 전력 비용에 따라 영업현금이 달라집니다.",
     "매도 단가가 채굴 원가보다 빠르게 오르면 마진 개선", "전력비가 오르거나 보유량이 줄면 완충 여력 약화", "월간 생산량과 코인당 원가"),
    (r"수주|공급계약|공급 계약|계약 체결|계약 해지", "수주·계약",
     "계약액은 매출 인식 시점과 원가를 거쳐 이익에 반영됩니다.",
     "납품과 대금 회수가 예정대로 진행되면 매출 가시성 개선", "납기 지연이나 원가 상승 시 수익성 악화", "계약 공시와 실제 인도 일정"),
    (r"공장.{0,14}(신설|문을 열|문을 여|착공|증설|준공|가동)|설비투자|설비 투자|생산시설.{0,28}투입", "설비투자",
     "초기 투자로 현금 유출이 늘 수 있습니다. 이후 수주와 가동률이 고정비를 감당할 수 있는지가 관건입니다.",
     "고객사 주문이 늘고 가동률이 오르면 단위당 원가 하락", "일정 지연이나 낮은 가동률로 비용 부담 지속", "실제 투자액과 양산 시점, 고객사 주문"),
    (r"가이던스|매출 전망|실적 전망|매출 목표|예상.*웃돌|시장 예상.*하회", "실적 전망",
     "회사 전망이 시장의 이익 예상치를 바꾸려면 실제 매출과 마진이 뒷받침돼야 합니다.",
     "주문 증가와 마진 방어가 확인되면 이익 추정치 상향 여지", "매출 목표 미달 또는 비용 증가 시 기대 반납", "다음 분기 매출 가이던스와 매출총이익률"),
    (r"영업익|영업이익|순이익|매출|실적|흑자|적자|주당순익", "실적",
     "매출 증가분이 주주에게 귀속되는 이익과 현금으로 이어지는지가 관건입니다.",
     "영업이익률과 영업현금흐름이 함께 개선되면 재평가 여지", "일회성 이익이나 비용 증가가 확인되면 상승 제한", "분기보고서의 지배주주 순이익과 현금흐름"),
    (r"(낸드|메모리|D램|반도체).{0,20}(현물|고정거래가)", "메모리 가격",
     "현물 가격과 장기 계약 가격은 다르게 움직일 수 있습니다. 계약 단가까지 내려가면 수익성이 약해질 수 있습니다.",
     "재고가 줄고 계약 가격이 반등하면 마진 회복 가능", "계약 가격까지 하락하면 이익 전망 하향 위험", "분기 평균 판매단가와 재고, 고정거래가격"),
    (r"HBM|낸드|D램|메모리|반도체|GPU", "반도체 수요",
     "제품 단가와 출하량, 생산 원가가 영업이익에 미치는 영향을 함께 봐야 합니다.",
     "고객 주문과 판매 단가가 함께 오르면 이익 개선 기대", "가격 하락과 재고 증가가 겹치면 마진 압박", "출하량·평균 판매단가·재고"),
    (r"출시|신제품|판매량|판매가|출고가|공개했|내놨어요|선보였", "제품·판매",
     "판매 대수와 실제 판매 단가가 개발·마케팅 비용을 얼마나 상쇄하는지가 중요합니다.",
     "초기 판매 호조와 가격 유지 시 이익 개선 기대", "할인 확대나 주문 취소 시 수익성 부담", "판매량과 유통 재고"),
    (r"관세|수출 제한|규제|제재|수출 통제", "정책·규제",
     "판매 가능한 시장과 고객에게 전가할 수 있는 비용이 달라질 수 있습니다.",
     "예외 적용이나 규제 완화 시 비용 부담 축소", "적용 확대와 판매 제한 시 마진 압박", "최종 적용 대상과 시행일"),
    (r"인수|합병|지분 매각|경영권", "인수·합병",
     "거래 조건과 자금 조달 방식에 따라 주주 몫이 달라집니다.",
     "본계약과 예상 절감액 확인 시 불확실성 완화", "과도한 인수 비용이나 승인 지연 시 부담", "계약 조건과 승인 일정"),
]


def parse_time(value):
    raw = str(value or "").strip()
    try:
        try:
            dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except ValueError:
            dt = parsedate_to_datetime(raw)
        return dt.astimezone(KST) if dt.tzinfo else None
    except (ValueError, TypeError, OverflowError):
        return None


def extract(row, asof):
    """Reject unverified, mismatched, stale and future reports. Never infer an event timestamp."""
    if not (row.get("detail_visible") is True and row.get("publication_status") == "detail"
            and row.get("article_body_status") in {"full_text", "verified_reconstruction"}
            and (row.get("quality_gate") or {}).get("passed") is True
            and (row.get("identity_check") or {}).get("ok") is True):
        return None
    published = parse_time(row.get("body_published_at")) or parse_time(row.get("published_time"))
    if not published or not timedelta(0) <= asof - published <= timedelta(hours=72):
        return None
    url = str(row.get("article_source_url") or row.get("canonical_source_url") or "")
    try:
        parsed = urlsplit(url)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.port not in (443, None):
            return None
    except ValueError:
        return None
    title = str(row.get("title") or "")
    if re.search(r"루머|찌라시|매수 추천|목표가 추천|AI 예측|코인 예측|로또", title):
        return None
    chunks = [s.strip() for s in (row.get("article_summary") or []) if isinstance(s, str)]
    if not chunks or (re.search(r"\(\d{2}\.\d{2}\)\s*$", title) and not title.endswith(published.strftime("(%m.%d)"))):
        return None
    body = " ".join(chunks)
    if not re.search("[가-힣]{2}", body) or len(body) < 85:
        return None
    sentences = re.split(r"(?<=[.!?])\s+|(?<=다) (?=[가-힣0-9])", body)
    choices = []
    for code, pattern in PATTERNS.items():
        match = pattern.search(body)
        # A sector story can name two issuers in the same explicit price comparison.
        sector = match and match.start()<130 and re.search("낸드|D램|메모리|반도체", title) and code in {"005930.KS","000660.KS","MU","NVDA","AVGO"}
        if not match or not (pattern.search(title) or sector):
            continue
        first = next((s for s in sentences
                      if pattern.search(s) and 22 <= len(s) <= 220 and s.strip('. ') != title.strip('. ')
                      and not re.search("매수|매도 추천|필자|목표가|구독|클릭|관련기사", s)), None)
        if not first:
            continue
        if sector and not pattern.search(title) and re.search(r"\d+(?:\.\d+)?%",first) and first in chunks[0] and len(chunks[0]) <= 190:
            first = chunks[0]
        elif not pattern.search(title):
            continue
        topic = next((t for t in THESIS if re.search(t[0], first, re.I)), None)
        if not topic:
            continue
        if first in sentences:
            i = sentences.index(first)
            if i and re.search(r"현지|이곳|해당 지역|이 사업|이 계약", first):
                context = sentences[i-1]
                if len(context)+len(first) <= 210 and not re.search(r"클릭|구독|목표가|매수|추천", context):
                    first = context.rstrip(".") + ". " + first
        choices.append((match.start(), code, first, topic))
    if not choices:
        return None
    start, symbol, snippet, (_, theme, path, up, down, check) = min(choices)
    age = (asof-published).total_seconds()/3600
    score = 72-age + 8*int(bool(row.get("important"))) + 4*int(bool(re.search(r"\d", snippet))) - min(15, start/15)
    return dict(symbol=symbol, name=NAMES[symbol].split("|")[0], market="KR" if "." in symbol else "US",
                headline=title, summary=snippet.rstrip(".")+"." if snippet[-1] not in "?!" else snippet,
                basis=row["article_body_status"],
                source=url, publisher=str(row.get("publisher") or "원문"), published_at=published.isoformat(timespec="seconds"),
                theme=theme, path=path, upside=up, downside=down, check=check, score=score)


def select(rows, asof):
    candidates = (extract(row, asof) for row in rows if isinstance(row, dict))
    ranked = sorted(filter(None, candidates), key=lambda c: -c["score"])
    picks, used, links = [], set(), set()
    for c in ranked:
        if c["symbol"] in used or c["source"] in links:
            continue
        if sum(p["market"] == c["market"] for p in picks) >= 3:
            continue
        c.pop("score")
        used.add(c["symbol"])
        links.add(c["source"])
        picks.append(c)
    return picks


def benchmark(symbol):
    if symbol.endswith(".KS"):
        return "^KS11"
    if symbol.endswith(".KQ"):
        return "^KQ11"
    return "^GSPC"


def decode_quotes(data, symbol, asof):
    """Session dates are exchange-local. Never use a partial bar, an adjusted close or a future bar."""
    raw = data["chart"]["result"][0]
    meta = raw["meta"]
    korean = symbol.endswith((".KS", ".KQ")) or symbol in {"^KS11", "^KQ11"}
    zone = KST if korean else NY
    currency = "KRW" if korean else "USD"
    if meta.get("symbol") != symbol or meta.get("currency") != currency or meta.get("exchangeTimezoneName") != zone.key:
        raise ValueError("symbol, currency or exchange mismatch")
    regular = meta.get("currentTradingPeriod", {}).get("regular", {})
    end = datetime.fromtimestamp(regular["end"], zone) if regular.get("end") else None
    split_days = {datetime.fromtimestamp(s["date"], zone).date() for s in
                  (raw.get("events", {}).get("splits") or {}).values()}
    values = raw["indicators"]["quote"][0]["close"]
    ticks = raw.get("timestamp") or []
    if len(ticks) != len(values):
        raise ValueError("invalid close series")
    result = {}
    for tick, price in zip(ticks, values):
        local_day = datetime.fromtimestamp(tick, zone).date()
        close = datetime.combine(local_day, time(15, 30) if korean else time(16), zone)
        if end and end.date() == local_day:
            close = end
        if local_day.weekday() >= 5 or close + timedelta(minutes=15) > asof:
            continue
        amount = float(price) if price is not None else 0
        result[local_day] = (close, amount if math.isfinite(amount) and amount > 0 else None, local_day in split_days)
    return result


def quotes(symbol, asof):
    if symbol not in NAMES and symbol not in BENCHMARKS:
        return {}
    encoded = quote(symbol, safe="")
    for host in ("query1", "query2"):
        url = f"https://{host}.finance.yahoo.com/v8/finance/chart/{encoded}?interval=1d&range=6mo&events=splits"
        try:
            req = Request(url, headers={"User-Agent": "Mozilla/5.0 KoreanRealEstateMarketSnapshot/1.0"})
            with urlopen(req, timeout=8) as response:
                result = decode_quotes(json.load(response), symbol, asof)
            if result:
                return result
        except (OSError, ValueError, TypeError, KeyError, IndexError, OverflowError):
            continue
    return {}


def observed(symbol, stock, index, published, asof):
    """Use the first completed session ending after publication. Earlier bars are context only."""
    ref = benchmark(symbol)
    base = {"status": "unavailable", "benchmark": BENCHMARKS[ref],
            "stock_url": f"https://finance.yahoo.com/quote/{quote(symbol, safe='')}/history/",
            "index_url": f"https://finance.yahoo.com/quote/{quote(ref, safe='')}/history/"}
    if not stock:
        return base
    timeline = sorted(index or stock)
    after = [d for d in timeline if (index or stock)[d][0] > published]
    if not timeline or (asof - (index or stock)[timeline[-1]][0]) > timedelta(days=5):
        return base
    target = after[0] if after else timeline[-1]
    pos = timeline.index(target)
    if pos == 0 or target not in stock or not stock[target][1]:
        return base
    prev = timeline[pos-1]
    if not stock.get(prev, (None, None))[1] or (target-prev).days>7 or stock[target][2]:
        return base
    close_time, close, _ = stock[target]
    prior = stock[prev][1]
    if close_time > asof or (after and stock[prev][0] >= published):
        return base
    if abs(close / prior - 1) > 0.5:
        return base
    # Daily bars span the entire session. Changes are observations, never isolated event returns.
    change = 100*(close/prior-1)
    comparative = None
    if index and index[target][1] and index[prev][1]:
        comparative = 100*(index[target][1]/index[prev][1]-1)
    series = [dict(date=d.isoformat(), close=round(stock[d][1], 4)) for d in timeline[max(0,pos-5):pos+1]
              if d in stock and stock[d][1]]
    if any(stock[d][2] for d in timeline[max(0,pos-5):pos+1] if d in stock):
        series = series[-2:]
    return dict(base, status="observed" if after else "pending",
                session=target.isoformat(), previous_session=prev.isoformat(),
                close=round(close, 4), previous=round(prior, 4),
                currency="USD" if ref == "^GSPC" else "KRW", change=round(change, 2),
                benchmark_change=round(comparative, 2) if comparative is not None else None,
                spread=round(change-comparative, 2) if comparative is not None else None, history=series)


def outlook(card):
    result = card["price"]
    if result["status"] == "unavailable":
        return "시세가 부족해 단기 방향 판단을 보류합니다."
    if result["status"] == "pending":
        ref = result["benchmark"]
        value = f"{result['close']:,.0f}원" if result["currency"] == "KRW" else f"{result['close']:,.2f}달러"
        if result["spread"] is None:
            return f"보도 전 종가 {value}와 비교할 첫 정규장 종가를 기다립니다. 지수 대비 방향은 확인 전입니다."
        if result["change"] > 0 and result["spread"] > 0:
            return f"보도 전에는 시장보다 강했습니다. 다음 종가가 {value}를 웃돌고 {ref}보다 더 오르면 강세 지속에 무게를 둡니다."
        if result["change"] < 0 and result["spread"] < 0:
            return f"보도 전에는 시장보다 약했습니다. 다음 종가가 {value}를 밑돌고 {ref} 대비 부진이 이어지면 추가 하락 위험이 있습니다."
        return f"주가와 지수 대비 성과의 방향이 달랐습니다. 다음 종가가 {value}를 회복하고 {ref}도 앞서는지 확인합니다."
    if result["spread"] is None:
        return "같은 거래일의 지수 종가가 부족해 상대 강도 판단을 보류합니다."
    if result["change"] > 0 and result["spread"] > 0:
        return "다음 거래일에도 시장보다 강하고 이번 종가를 지키면 상승 지속 가능성이 있습니다. 시장 대비 약세로 돌아서면 근거가 약해집니다."
    if result["change"] < 0 and result["spread"] < 0:
        return "시장보다 약한 흐름이 이어지면 추가 하락 위험이 있습니다. 직전 종가를 회복하고 시장을 앞서면 이 판단을 재검토합니다."
    return "절대 등락과 시장 대비 강도가 일치하지 않아 추세 판단을 보류합니다. 다음 종가와 지수 대비 방향을 함께 확인합니다."


# A missing headline must not remove a symbol from the comparison.
WATCH = ("000660.KS", "005930.KS", "MU", "NVDA", "TSM")


def ema(values, n):
    if len(values) < n:
        return None
    avg = sum(values[:n]) / n
    for price in values[n:]:
        avg += (price - avg) * 2 / (n + 1)
    return round(avg, 2)


def rsi14(values):
    changes = [b - a for a, b in zip(values, values[1:])]
    if len(changes) < 14:
        return None
    gain = sum(max(delta, 0) for delta in changes[:14]) / 14
    loss = sum(max(-delta, 0) for delta in changes[:14]) / 14
    for delta in changes[14:]:
        gain = (gain * 13 + max(delta, 0)) / 14
        loss = (loss * 13 + max(-delta, 0)) / 14
    return round(100 * gain / (gain + loss), 1) if gain + loss else None


def comparison(symbol, stock, index):
    """Contiguous exchange sessions only. Do not bridge a gap or a split."""
    ref = benchmark(symbol)
    row = dict(symbol=symbol, name=NAMES[symbol].split("|")[0], benchmark=BENCHMARKS[ref],
               currency="KRW" if symbol.endswith((".KS", ".KQ")) else "USD")
    if not stock or not index or max(stock) != max(index):
        return row
    days = []
    for day in sorted(stock.keys() | index.keys(), reverse=True):
        if day not in stock or day not in index or not stock[day][1] or not index[day][1]:
            break
        days.append(day)
        if stock[day][2] or index[day][2]:
            break
    if not days:
        return row
    days.reverse()
    prices = [stock[d][1] for d in days]
    series = {}
    for n in (1, 5, 20, 60):
        if len(days) <= n:
            continue
        start = days[-1-n]
        change = 100 * (prices[-1] / prices[-1-n] - 1)
        market = 100 * (index[days[-1]][1] / index[start][1] - 1)
        series[n] = dict(start=start.isoformat(), change=round(change, 2), spread=round(change-market, 2))
    row.update(session=days[-1].isoformat(), close=round(prices[-1], 2), returns=series,
               ema={n: ema(prices, n) for n in (9, 20, 60)}, rsi=rsi14(prices), samples=len(days))
    return row


def build(asof, fetch=quotes, source=CONTENT / "news"):
    rows = []
    for age in range(4):
        f = source / f"{asof.date()-timedelta(days=age)}.json"
        if not f.is_file():
            continue
        data = json.loads(f.read_text(encoding="utf8"))
        if data.get("date") == f.stem:
            rows.extend(data["items"])
    cards = select(rows, asof)
    codes = {c["symbol"] for c in cards} | set(WATCH)
    codes |= {benchmark(code) for code in codes}
    with ThreadPoolExecutor(max_workers=3) as pool:
        jobs = {code: pool.submit(fetch, code, asof) for code in sorted(codes)}
        bars = {code: job.result() for code, job in jobs.items()}
    for card in cards:
        code = card["symbol"]
        card["price"] = observed(code, bars[code], bars[benchmark(code)], parse_time(card["published_at"]), asof)
        card["outlook"] = outlook(card)
    watch = [comparison(code, bars[code], bars[benchmark(code)]) for code in WATCH]
    return {"as_of": asof.isoformat(timespec="minutes"), "date": asof.date().isoformat(),
            "cards": cards, "watch": watch}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--edition", choices=["morning", "live"], required=True)
    args = parser.parse_args()
    now = datetime.now(KST)
    result = build(now)
    output = CONTENT / "company-news"
    output.mkdir(exist_ok=True)
    file = output / ("live.json" if args.edition == "live" else f"{now.date()}.json")
    old = json.loads(file.read_text(encoding="utf8")) if file.exists() else {}
    if old.get("date") == result["date"] and old.get("cards") and not result["cards"]:
        result["cards"] = old["cards"]
        result["cards_as_of"] = old.get("cards_as_of", old["as_of"])
    if (not any(row.get("session") for row in result["watch"]) and old.get("watch")
            and args.edition == "live"):
        result["watch"] = old["watch"]
        result["watch_as_of"] = old.get("watch_as_of", old["as_of"])
    tmp = file.with_suffix(".tmp")
    tmp.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf8")
    tmp.replace(file)
    print(file.name, [(c["symbol"], c["price"]["status"]) for c in result["cards"]])


if __name__ == "__main__":
    main()
