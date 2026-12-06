"""Alpha Engine app feed: raw Yahoo candles per symbol/timeframe -> bars.json (for the phone app)."""
import json, time, urllib.parse
import requests

CFG = json.load(open("config.json", encoding="utf-8"))
SYMS = list(dict.fromkeys(CFG["symbols"] + ["SPY", "TA35.TA", "^VIX", "BTC-USD", "ILS=X"]))
TFS = {"1d": ("1d", "1y"), "1h": ("60m", "1mo"), "1wk": ("1wk", "5y")}
S = requests.Session()
S.headers["User-Agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36"
META = ("currency", "regularMarketPrice", "previousClose", "chartPreviousClose", "shortName", "longName", "currentTradingPeriod")
r6 = lambda v: None if v is None else float(f"{v:.6g}")
out, errors = {}, []
for sym in SYMS:
    for tf, (interval, rng) in TFS.items():
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}"
        try:
            for a in range(3):
                r = S.get(url, params={"interval": interval, "range": rng, "includePrePost": "false"}, timeout=20)
                if r.status_code == 429: time.sleep(3 * (a + 1)); continue
                r.raise_for_status(); break
            res = r.json()["chart"]["result"][0]
            q = res["indicators"]["quote"][0]
            out.setdefault(sym, {})[tf] = {
                "meta": {k: res["meta"].get(k) for k in META if k in res["meta"]},
                "timestamp": res.get("timestamp", []),
                "indicators": {"quote": [{k: [r6(v) if k != "volume" else v for v in (q.get(k) or [])]
                                          for k in ("open", "high", "low", "close", "volume")}]}}
        except Exception as e:
            errors.append(f"{sym} {tf}: {str(e)[:120]}")
        time.sleep(0.3)
json.dump({"at": int(time.time() * 1000), "d": out, "errors": errors}, open("bars.json", "w"), separators=(",", ":"))
print(f"bars: {len(out)} symbols, {len(errors)} errors")
