"""IO Capital price feed: Yahoo Finance -> prices.json (latest quotes) + history.json (2y daily closes).

Runs every ~10 minutes from .github/workflows/prices.yml and is published to the `prices` branch.
Symbols = config.json "symbols" + io-capital/symbols.json + a few defaults.
If a symbol fails this run, its last good value from the previous run is kept (marked by its own "at").
"""
import json, os, sys, time, datetime as dt, urllib.parse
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
                      params={"range": "2y", "interval": "1d", "includePrePost": "false"}, timeout=20)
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
            {"cur": cur, "t": t, "c": [r(x) for x in c]})

prev_px = load("prev/prices.json", {}).get("px", {})
prev_h = load("prev/history.json", {}).get("h", {})
now = int(time.time() * 1000)
px, hist, errors = {}, {}, []
for s in SYMS:
    try:
        a, b = quote(s); a["at"] = now; px[s], hist[s] = a, b
    except Exception as e:
        errors.append(f"{s}: {str(e)[:150]}")
        if s in prev_px: px[s] = prev_px[s]
        if s in prev_h: hist[s] = prev_h[s]
    time.sleep(0.25)

ok = sum(1 for s in px if px[s].get("at") == now)
os.makedirs("out", exist_ok=True)
fx = px.get("ILS=X", {}).get("p")
json.dump({"at": now, "usdils": fx, "px": px, "ok": ok, "total": len(SYMS), "errors": errors},
          open("out/prices.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
json.dump({"at": now, "h": hist}, open("out/history.json", "w", encoding="utf-8"), separators=(",", ":"))
print(f"prices: {ok}/{len(SYMS)} fresh, {len(errors)} errors")
for e in errors: print("  ", e)
if ok == 0: sys.exit("no prices fetched at all")   # fail the run so GitHub e-mails the owner
