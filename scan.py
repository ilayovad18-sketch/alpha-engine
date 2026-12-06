"""Alpha Engine scanner: Yahoo Finance + Drushim + JobMaster -> data.json"""
import json, re, time, html, urllib.parse
import requests

CFG = json.load(open("config.json", encoding="utf-8"))
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36", "Accept-Language": "he-IL,he;q=0.9,en;q=0.8"}
S = requests.Session(); S.headers.update(UA)
errors = []

# ---------- indicators ----------
def ema(v, n):
    k, out = 2 / (n + 1), []
    for i, x in enumerate(v):
        out.append(x if i == 0 else x * k + out[-1] * (1 - k))
    return out

def rsi(c, n=14):
    if len(c) <= n: return None
    g = l = 0.0
    for i in range(1, n + 1):
        d = c[i] - c[i - 1]; g += max(d, 0); l += max(-d, 0)
    g /= n; l /= n
    for i in range(n + 1, len(c)):
        d = c[i] - c[i - 1]
        g = (g * (n - 1) + max(d, 0)) / n; l = (l * (n - 1) + max(-d, 0)) / n
    return 100.0 if l == 0 else 100 - 100 / (1 + g / l)

def atr(h, l, c, n=14):
    tr = [h[0] - l[0]] + [max(h[i] - l[i], abs(h[i] - c[i-1]), abs(l[i] - c[i-1])) for i in range(1, len(c))]
    return sum(tr[-n:]) / min(n, len(tr))

def score(p, e20, s50, r, mh, chg):
    s = 50.0
    s += 12 if p > e20 else -12
    if s50: s += 10 if e20 > s50 else -10; s += 6 if p > s50 else -6
    if r is not None:
        if r > 70: s -= (r - 70) * 0.8
        elif r < 30: s += (30 - r) * 0.5
        else: s += (r - 50) * 0.4
    if mh is not None: s += 8 if mh > 0 else -8
    s += max(-6, min(6, chg))
    return round(max(0, min(100, s)))

def yahoo(sym):
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?range=1y&interval=1d"
    for attempt in range(3):
        r = S.get(url, timeout=20)
        if r.status_code == 429: time.sleep(3 * (attempt + 1)); continue
        r.raise_for_status(); break
    res = r.json()["chart"]["result"][0]
    q = res["indicators"]["quote"][0]
    rows = [(h, l, c) for h, l, c in zip(q["high"], q["low"], q["close"]) if None not in (h, l, c)]
    if len(rows) < 30: raise ValueError("too few bars")
    h, l, c = map(list, zip(*rows))
    meta = res["meta"]; cur = meta.get("currency", "USD")
    div = 100.0 if cur in ("ILA", "ILa") else 1.0        # TASE quotes are in agorot
    cur = "ILS" if div == 100 else cur
    h, l, c = [x / div for x in h], [x / div for x in l], [x / div for x in c]
    price = (meta.get("regularMarketPrice") or c[-1] * div) / div
    prev = c[-2] if abs(c[-1] - price) / price < 1e-6 else c[-1]   # last bar may be today's
    e20 = ema(c, 20)[-1]; s50 = sum(c[-50:]) / 50 if len(c) >= 50 else None
    macd = [a - b for a, b in zip(ema(c, 12), ema(c, 26))]; sig = ema(macd, 9)
    mh = macd[-1] - sig[-1]; r_ = rsi(c); chg = (price / prev - 1) * 100 if prev else 0.0
    rd = lambda x, n=4: None if x is None else round(x, n)
    return {"sym": sym, "price": rd(price), "chg": rd(chg, 2), "sc": score(price, e20, s50, r_, mh, chg),
            "rsi": rd(r_, 1), "ema20": rd(e20), "sma50": rd(s50), "macdh": rd(mh), "atr": rd(atr(h, l, c)), "cur": cur}

market, usdils = [], None
try:
    usdils = round(yahoo("ILS=X")["price"], 4)
except Exception as e:
    errors.append(f"usdils: {e}")
for sym in CFG["symbols"]:
    try: market.append(yahoo(sym))
    except Exception as e: errors.append(f"{sym}: {e}")
    time.sleep(0.4)

# ---------- jobs ----------
AREA = [w.lower() for w in CFG.get("area_words", [])]
KW = CFG.get("job_keywords", [])
def clean(s): return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()
def in_area(loc): return any(w in (loc or "").lower() for w in AREA)
def job_score(title, kw, area):
    t = title.lower(); s = 40 + 30 * sum(k.lower() in t for k in KW) + (25 if area else 0)
    return min(100, s)

jobs, seen = [], set()
def add(title, company, loc, date, url, src, kw):
    if not url or url in seen or not title: return
    seen.add(url); a = in_area(loc + " " + title)
    jobs.append({"title": title[:140], "company": company[:80], "loc": loc[:60], "date": date, "url": url,
                 "src": src, "inArea": a, "sc": job_score(title, kw, a)})

def drushim(kw):
    r = S.get("https://www.drushim.co.il/api/jobs/search",
              params={"searchterm": kw, "ssaen": 1, "page": 0}, timeout=20,
              headers={"Accept": "application/json"})
    r.raise_for_status(); d = r.json()
    for it in d.get("ResultList", []) or []:
        jc = it.get("JobContent") or {}; co = it.get("Company") or {}; ji = it.get("JobInfo") or {}
        locs = ", ".join(a.get("City", {}).get("CityName", "") if isinstance(a.get("City"), dict) else str(a.get("CityName", ""))
                         for a in (jc.get("Addresses") or []))
        link = ji.get("Link") or ""
        if link and link.startswith("/"): link = "https://www.drushim.co.il" + link
        add(clean(jc.get("Name") or jc.get("FullName")), clean(co.get("CompanyDisplayName") or co.get("CompanyName")),
            clean(locs), str(ji.get("Date") or ji.get("DateDisplay") or ""), link, "drushim", kw)

def jobmaster(kw):
    r = S.get("https://www.jobmaster.co.il/jobs/", params={"q": kw}, timeout=20); r.raise_for_status()
    page = r.text
    for m in re.finditer(r'<article[^>]*JobItem[^>]*>(.*?)</article>', page, re.S):
        b = m.group(1)
        link = re.search(r'href="([^"]*(?:checknum|key=)[^"]*)"', b)
        title = re.search(r'class="[^"]*CardHeader[^"]*"[^>]*>(.*?)</', b, re.S)
        comp = re.search(r'class="[^"]*(?:ByTitle|CompanyNameLink)[^"]*"[^>]*>(.*?)</', b, re.S)
        loc = re.search(r'class="[^"]*jobLocation[^"]*"[^>]*>(.*?)</', b, re.S)
        date = re.search(r'class="[^"]*Gray[^"]*"[^>]*>(.*?)</', b, re.S)
        if not (link and title): continue
        u = html.unescape(link.group(1)); u = u if u.startswith("http") else urllib.parse.urljoin("https://www.jobmaster.co.il/", u)
        add(clean(title.group(1)), clean(comp.group(1)) if comp else "", clean(loc.group(1)) if loc else "",
            clean(date.group(1)) if date else "", u, "jobmaster", kw)

for kw in KW:
    for name, fn in (("drushim", drushim), ("jobmaster", jobmaster)):
        try: fn(kw)
        except Exception as e: errors.append(f"{name} '{kw}': {e}")
        time.sleep(1)
for name in ("drushim", "jobmaster"):
    if KW and not any(j["src"] == name for j in jobs):
        errors.append(f"{name}: 0 jobs parsed (site layout may have changed)")

jobs.sort(key=lambda j: (not j["inArea"], -j["sc"]))
out = {"at": int(time.time() * 1000), "usdils": usdils, "market": market,
       "jobs": jobs[:CFG.get("max_jobs", 80)], "errors": [str(e)[:200] for e in errors][:30]}
json.dump(out, open("data.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(f"market={len(market)} jobs={len(jobs)} errors={len(errors)}")
