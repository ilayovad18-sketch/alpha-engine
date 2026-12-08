"""IO Capital price feed: Yahoo Finance -> prices.json (latest quotes) + history.json (2y daily closes).

History is stored UNADJUSTED (real traded prices), with split and dividend events alongside,
so the app can multiply share counts on a split and add dividends to cash.
GEMEL:<fund id> symbols (provident / study funds) come from the Capital Market Authority's
Gemel-Net open data on data.gov.il: monthly returns turned into a price index (start = 100).

Runs every ~10 minutes from .github/workflows/prices.yml and is published to the `prices` branch.
Symbols = config.json "symbols" + io-capital/symbols.json + a few defaults.
If a symbol fails this run, its last good value from the previous run is kept (marked by its own "at").
"""
import json, math, os, sys, time, datetime as dt, urllib.parse
import requests

def load(path, default):
    try:
        with open(path, encoding="utf-8") as f: return json.load(f)
    except Exception: return default

CFG = load("config.json", {})
EXTRA = load("io-capital/symbols.json", [])
DEFAULTS = ["ILS=X", "SPY", "QQQ", "TA35.TA", "^GSPC", "BTC-USD"]
SYMS = list(dict.fromkeys(s.strip().upper() for s in CFG.get("symbols", []) + EXTRA + DEFAULTS if s and s.strip()))
if len(sys.argv) > 1: SYMS = [s.upper() for s in sys.argv[1:]]   # manual check: python prices.py AAPL TEVA.TA

S = requests.Session()
S.headers["User-Agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
HOSTS = ("query1.finance.yahoo.com", "query2.finance.yahoo.com")

def chart(sym):
    last = None
    for a in range(4):
        host = HOSTS[a % 2]
        try:
            r = S.get(f"https://{host}/v8/finance/chart/{urllib.parse.quote(sym)}",
                      params={"range": "2y", "interval": "1d", "includePrePost": "false", "events": "div,splits"}, timeout=20)
            if r.status_code in (429, 500, 502, 503, 504):
                last = f"HTTP {r.status_code}"; time.sleep(2 * (a + 1)); continue
            r.raise_for_status()
            res = (r.json().get("chart") or {}).get("result")
            if not res: raise ValueError("unknown symbol")
            return res[0]
        except (requests.RequestException, ValueError) as e:
            last = str(e)[:120]
            if "unknown symbol" in last or "404" in last: break
            time.sleep(1.5)
    raise RuntimeError(last or "failed")

def quote(sym):
    res = chart(sym); meta = res["meta"]
    cur = meta.get("currency") or "USD"
    div = 100.0 if cur in ("ILA", "ILa") else 1.0           # TASE quotes come in agorot
    cur = "ILS" if div == 100 else cur
    off = int(meta.get("gmtoffset") or 0)
    day = lambda ts: dt.datetime.fromtimestamp(ts + off, dt.timezone.utc).strftime("%Y-%m-%d")
    q = (res.get("indicators") or {}).get("quote", [{}])[0]
    t, c = [], []
    for ts, v in zip(res.get("timestamp") or [], q.get("close") or []):
        if v is None: continue
        d = day(ts)
        if t and t[-1] == d: c[-1] = v / div
        else: t.append(d); c.append(v / div)
    # Yahoo closes are split-adjusted; undo that so they match real trade prices.
    ev = res.get("events") or {}
    sp = sorted((day(int(x["date"])), float(x["numerator"]) / float(x["denominator"]))
                for x in (ev.get("splits") or {}).values()
                if x.get("numerator") and x.get("denominator") and float(x["denominator"]) > 0)
    sp = [(d, r) for d, r in sp if r > 0 and abs(r - 1) > 1e-9]
    later = lambda d: math.prod(r for sd, r in sp if sd > d)
    c = [v * later(d) for d, v in zip(t, c)]
    dv = sorted((day(int(x["date"])), float(x["amount"]) / div * later(day(int(x["date"]))))
                for x in (ev.get("dividends") or {}).values() if x.get("amount"))
    p = meta.get("regularMarketPrice")
    p = p / div if p else (c[-1] if c else None)
    if not p: raise ValueError("no price")
    mt = int(meta.get("regularMarketTime") or time.time())
    md = day(mt)
    if t and t[-1] == md: c[-1] = p
    elif not t or t[-1] < md: t.append(md); c.append(p)
    pc = c[-2] if len(c) >= 2 else p
    r = lambda x: float(f"{x:.6g}")
    name = (meta.get("shortName") or meta.get("longName") or "")[:60]
    return ({"p": r(p), "pc": r(pc), "cur": cur, "name": name, "mt": mt * 1000},
            {"cur": cur, "t": t, "c": [r(x) for x in c],
             "sp": [[d, r(x)] for d, x in sp], "dv": [[d, r(x)] for d, x in dv]})

GOV = "https://data.gov.il/api/3/action/datastore_search"
GEMEL_RES = "a30dcbea-a1d2-482c-ae29-8f781f5025fb"   # Gemel-Net monthly returns
def gemel(sym):
    fid = sym.split(":", 1)[1]
    if not fid.isdigit(): raise ValueError("fund id must be a number")
    r = S.get(GOV, params={"resource_id": GEMEL_RES, "filters": json.dumps({"FUND_ID": int(fid)}),
                           "limit": 400, "sort": "REPORT_PERIOD asc"}, timeout=30)
    r.raise_for_status(); d = r.json()
    if not d.get("success"): raise ValueError("data.gov.il refused the query")
    rows = (d.get("result") or {}).get("records") or []
    if not rows: raise ValueError("fund not found in Gemel-Net")
    pts, idx, name = [], 100.0, ""
    for row in rows:
        per, y = str(row.get("REPORT_PERIOD") or "").replace("-", "")[:6], row.get("MONTHLY_YIELD")
        if len(per) != 6 or y in (None, ""): continue
        yy, mm = int(per[:4]), int(per[4:])
        end = (dt.date(yy + mm // 12, mm % 12 + 1, 1) - dt.timedelta(days=1)).isoformat()
        idx *= 1 + float(y) / 100
        if pts and pts[-1][0] == end: pts[-1] = (end, idx)
        else: pts.append((end, idx))
        name = str(row.get("FUND_NAME") or name)
    if not pts: raise ValueError("no monthly returns")
    t, c = [x[0] for x in pts], [x[1] for x in pts]
    r6 = lambda x: float(f"{x:.6g}")
    return ({"p": r6(c[-1]), "pc": r6(c[-2] if len(c) > 1 else c[-1]), "cur": "ILS", "name": name[:60],
             "mt": int(dt.datetime.fromisoformat(t[-1]).timestamp() * 1000), "monthly": True},
            {"cur": "ILS", "t": t, "c": [r6(x) for x in c], "sp": [], "dv": []})

prev_px = load("prev/prices.json", {}).get("px", {})
prev_h = load("prev/history.json", {}).get("h", {})
now = int(time.time() * 1000)
px, hist, errors = {}, {}, []
for s in SYMS:
    if s.startswith("GEMEL:") and s in prev_px and s in prev_h and now - prev_px[s].get("at", 0) < 6 * 3600e3 and len(sys.argv) == 1:
        px[s], hist[s] = prev_px[s], prev_h[s]; continue
    try:
        a, b = (gemel if s.startswith("GEMEL:") else quote)(s); a["at"] = now; px[s], hist[s] = a, b
    except Exception as e:
        errors.append(f"{s}: {str(e)[:150]}")
        if s in prev_px: px[s] = prev_px[s]
        if s in prev_h: hist[s] = prev_h[s]
    time.sleep(0.25)

ok = len(SYMS) - len(errors)
os.makedirs("out", exist_ok=True)
fx = px.get("ILS=X", {}).get("p")
json.dump({"at": now, "usdils": fx, "px": px, "ok": ok, "total": len(SYMS), "errors": errors},
          open("out/prices.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
json.dump({"at": now, "h": hist}, open("out/history.json", "w", encoding="utf-8"), separators=(",", ":"))
print(f"prices: {ok}/{len(SYMS)} fresh, {len(errors)} errors")
for e in errors: print("  ", e)
if ok == 0: sys.exit("no prices fetched at all")   # fail the run so GitHub e-mails the owner
